import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SPARK_ACTION_OPTION,
  macOnlyCard,
  type BrowserHostRequest,
  type MemberMessage,
} from '@spark-outpost/contracts';
import { BrowserHostError } from '../src/browser/host-client.ts';
import { decideApproval, getApproval } from '../src/persistence/approvals.ts';
import { addToQueue } from '../src/persistence/chat-queue.ts';
import { endSignInWaits } from '../src/persistence/browser-handoffs.ts';
import {
  claimMemberMessages,
  deliverMemberMessages,
  insertMemberMessage,
  noteMessageDelay,
  setMemberMessageStatus,
} from '../src/persistence/member-messages.ts';
import { pgRunInbox } from '../src/run-store/pg-run-inbox.ts';
import { startSparkMcpHost, type SparkMcpHost } from '../src/spark-mcp/host.ts';
import {
  HANDOFF_MESSAGED_NO_TAB,
  HANDOFF_WAIT_MS,
} from '../src/spark-mcp/tools/browser/handoff.ts';
import { MAIN_AGENT_NOTE } from '../src/workflow/message-notes.ts';
import { relayWorkerMessage, sendNow } from '../src/workflow/queue-drain.ts';
import { linkedConversation, sendDo } from './approval-support.ts';
import { FakeBrowserHost, ORIGIN } from './spark-browser-sign-in-fake.ts';
import {
  connectClient,
  pendingCard,
  recordedHooks,
  toolDeps,
  type RecordedHooks,
} from './spark-mcp-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let host: SparkMcpHost;
let client: Client | null = null;
let recorded: RecordedHooks;
let fake: FakeBrowserHost;

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
  fake = new FakeBrowserHost();
  base = realpathSync(mkdtempSync(path.join(tmpdir(), 'spark-hand-over-')));
  mkdirSync(path.join(base, 'site'));
  host = await startSparkMcpHost(toolDeps(t, { browser: fake }));
});

afterEach(async () => {
  recorded.stop();
  await client?.close();
  client = null;
  await host.close();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
  await t.cleanup();
});

async function projectChat(mode = 'default') {
  const { conversationId } = await linkedConversation(t, path.join(base, 'site'));
  const runId = await sendDo(t, conversationId, 'Sign in and check the dashboard');
  await t.db.query(`UPDATE runs SET provider = 'claude', used_mode = $2 WHERE id = $1`, [
    runId,
    mode,
  ]);
  const scope = { workspaceId: t.workspaceId, conversationId, runId, actions: recorded.hooks };
  let grant = await host.grant(scope);
  let connected = await connectClient(grant);
  client = connected;
  return {
    conversationId,
    runId,
    async endAndStartAgain() {
      grant.revoke();
      await connected.close();
      grant = await host.grant(scope);
      connected = await connectClient(grant);
      client = connected;
    },
    async call(name: string, args: Record<string, unknown>) {
      const result = (await connected.callTool({ name, arguments: args })) as CallToolResult;
      const [first] = result.content;
      const text = first?.type === 'text' ? first.text : '{}';
      return result.isError ? { error: text } : (JSON.parse(text) as Record<string, unknown>);
    },
  };
}

type Chat = Awaited<ReturnType<typeof projectChat>>;

describe('handing the tab to the user to sign in', () => {
  const handOvers = () =>
    fake.ops('hand_over') as Extract<BrowserHostRequest, { op: 'hand_over' }>[];

  it('holds the tab with a card until the user selects Done, then gives it back', async () => {
    const chat = await projectChat('bypassPermissions');
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    expect(card.title).toBe(`Claude is waiting for you to sign in to ${ORIGIN}`);
    expect(card.payload.sparkAction).toEqual({
      action: 'browser_handoff',
      agent: 'Claude',
      site: ORIGIN,
      tabId: 'tab1',
    });
    expect(card.options.map((option) => option.name)).toEqual(['Done', 'Cancel']);
    await eventually(async () => handOvers().length === 1);
    expect(handOvers()[0]!.handoff).toEqual({ agent: 'Claude', site: ORIGIN, approvalId: card.id });
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.confirm,
      scope: 'once',
    });
    expect(await calling).toMatchObject({ outcome: 'handed_back', tab: 'tab1' });
    expect(handOvers().at(-1)!.handoff).toBeNull();
    expect(fake.ops('sign_in')).toEqual([]);
    const audits = (recorded.audited as { params: Record<string, unknown> }[])
      .map((entry) => entry.params)
      .filter((params) => params.action === 'hand_over');
    expect(audits.map((params) => params.result)).toEqual(['waiting', 'handed_back']);
  });

  it('does not say the tab was handed back when it is gone by Done', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    fake.failure = new BrowserHostError('no_tab', 'There is no tab tab1 in this chat.');
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.confirm,
      scope: 'once',
    });
    expect(await calling).toMatchObject({ outcome: 'tab_gone', tab: 'tab1' });
  });

  it('lets the user cancel, and frees the tab', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.decline,
      scope: 'once',
    });
    expect(await calling).toMatchObject({ outcome: 'cancelled' });
    expect(handOvers().at(-1)!.handoff).toBeNull();
  });

  it('tells the agent the user closed the tab when it is gone by Cancel', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    fake.failure = new BrowserHostError('no_tab', 'There is no tab tab1 in this chat.');
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.decline,
      scope: 'once',
    });
    const result = await calling;
    expect(result).toMatchObject({ outcome: 'tab_closed', tab: 'tab1' });
    expect(String(result.message)).toContain('The user closed the tab');
  });

  it('frees the tab when the user stops the turn, and is never answered from a paired device', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    expect(macOnlyCard(card.payload)).toBe(true);
    await eventually(async () => handOvers().length === 1);
    recorded.stop();
    expect(await calling).toMatchObject({ outcome: 'cancelled' });
    expect(handOvers().at(-1)!.handoff).toBeNull();
  });

  const message = (chat: Chat) =>
    sendNow(
      t.db,
      chat.conversationId,
      { id: randomUUID(), content: 'You sign in, use the saved one' },
      async () => ({ provider: 'claude' }),
    );

  it('ends the wait when the user sends a message, not when one is queued', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    await addToQueue(t.db, chat.conversationId, { id: randomUUID(), content: 'Later' });
    expect((await getApproval(t.db, card.id))!.status).toBe('pending');
    expect(await message(chat)).toBe('steering');
    expect(await calling).toMatchObject({ outcome: 'user_sent_message', tab: 'tab1' });
    expect(await getApproval(t.db, card.id)).toMatchObject({
      status: 'cancelled',
      decidedBy: 'user',
    });
    expect(handOvers().at(-1)!.handoff).toBeNull();
  });

  const duringPageRead = (act: () => Promise<unknown>) => {
    const request = fake.request.bind(fake);
    vi.spyOn(fake, 'request').mockImplementation((async (
      ...args: Parameters<typeof fake.request>
    ) => {
      if (args[0].op === 'page') await act();
      return request(...args);
    }) as typeof fake.request);
  };

  it('does not wait when the message came just before the card, however old its timestamp', async () => {
    const chat = await projectChat();
    duringPageRead(async () => {
      await message(chat);
      await t.db.query(`UPDATE member_messages SET created_at = now() - interval '1 minute'`);
    });
    const result = await chat.call('spark_browser_sign_in', { handOver: true });
    expect(result).toMatchObject({ outcome: 'user_sent_message' });
  });

  it('does not wait when a message the agent has not been given came before the call', async () => {
    const chat = await projectChat();
    await message(chat);
    const result = await chat.call('spark_browser_sign_in', { handOver: true });
    expect(result).toMatchObject({ outcome: 'user_sent_message' });
  });

  it('does not wait when the agent was being given a message and did not take it', async () => {
    const chat = await projectChat();
    await message(chat);
    const [offered] = await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    duringPageRead(() => setMemberMessageStatus(t.db, [offered!.id], 'queued'));
    const result = await chat.call('spark_browser_sign_in', { handOver: true });
    expect(result).toMatchObject({ outcome: 'user_sent_message' });
  });

  const offer = async (chat: Awaited<ReturnType<typeof projectChat>>) => {
    await message(chat);
    const [offered] = await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    return offered!;
  };
  const leavesTheAgent = [
    [
      'moved to the chat queue',
      (conversationId: string, sent: MemberMessage) =>
        pgRunInbox(t.db).requeueMessages(conversationId, [{ message: sent, fromChat: false }]),
    ],
    [
      'missed',
      (_conversationId: string, sent: MemberMessage) =>
        setMemberMessageStatus(t.db, [sent.id], 'missed'),
    ],
  ] as const;

  it.each(leavesTheAgent)('stops waiting when an offered message is %s', async (_how, leave) => {
    const chat = await projectChat();
    const offered = await offer(chat);
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    await leave(chat.conversationId, offered);
    expect(await calling).toMatchObject({ outcome: 'user_sent_message' });
  });

  it.each(leavesTheAgent)(
    'does not wait when an offered message is %s just before the card',
    async (_how, leave) => {
      const chat = await projectChat();
      const offered = await offer(chat);
      duringPageRead(() => leave(chat.conversationId, offered));
      const result = await chat.call('spark_browser_sign_in', { handOver: true });
      expect(result).toMatchObject({ outcome: 'user_sent_message' });
    },
  );

  it('keeps the message with the agent when the sign-in wait cannot be ended', async () => {
    const chat = await projectChat();
    const offered = await offer(chat);
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    await t.db.query(
      `ALTER TABLE approvals ADD CONSTRAINT no_cancel CHECK (status <> 'cancelled') NOT VALID`,
    );
    await expect(setMemberMessageStatus(t.db, [offered.id], 'queued')).rejects.toThrow('no_cancel');
    await t.db.query('ALTER TABLE approvals DROP CONSTRAINT no_cancel');
    const { rows } = await t.db.query('SELECT handed_at FROM member_messages WHERE id = $1', [
      offered.id,
    ]);
    expect(rows[0].handed_at).not.toBeNull();
    expect((await getApproval(t.db, card.id))!.status).toBe('pending');
    recorded.stop();
    await calling;
  });

  it('waits while the agent may have a message, and stops once it turns out it does not', async () => {
    const chat = await projectChat();
    await message(chat);
    const [offered] = await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await noteMessageDelay(t.db, [offered!.id], 'unanswered');
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await getApproval(t.db, card.id))!.status).toBe('pending');
    await setMemberMessageStatus(t.db, [offered!.id], 'queued');
    expect(await calling).toMatchObject({ outcome: 'user_sent_message' });
  });

  it('does not wait when a message sent before the call is saved just before the card', async () => {
    const chat = await projectChat();
    const sending = await t.db.connect();
    try {
      await sending.query('BEGIN');
      await sending.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [
        chat.conversationId,
      ]);
      await insertMemberMessage(sending, {
        id: randomUUID(),
        conversationId: chat.conversationId,
        runId: chat.runId,
        body: 'You sign in, use the saved one',
        urgency: 'now',
      });
      await endSignInWaits(sending, chat.runId);
      duringPageRead(() => sending.query('COMMIT'));
      const result = await chat.call('spark_browser_sign_in', { handOver: true });
      expect(result).toMatchObject({ outcome: 'user_sent_message' });
    } finally {
      sending.release();
    }
  });

  it('keeps waiting for the user after a message the agent already has or a note from an agent', async () => {
    const chat = await projectChat();
    await message(chat);
    const [had] = await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await deliverMemberMessages(t.db, [had!.id], chat.runId);
    duringPageRead(() =>
      insertMemberMessage(t.db, {
        id: randomUUID(),
        conversationId: chat.conversationId,
        runId: chat.runId,
        body: `${MAIN_AGENT_NOTE}\nWait.`,
        urgency: 'now',
      }),
    );
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    expect((await getApproval(t.db, card.id))!.status).toBe('pending');
    recorded.stop();
    await calling;
  });

  it('ends the wait when the user writes to a worker, so the agent can pass it on', async () => {
    const chat = await projectChat();
    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [chat.runId]);
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    await pendingCard(t);
    const { conversationId, runId } = chat;
    expect(
      await relayWorkerMessage(t.db, conversationId, runId, randomUUID(), 'worker-1', 'Hurry'),
    ).toBe(true);
    expect(await calling).toMatchObject({ outcome: 'user_sent_message' });
  });

  it('does not say the tab is back when the user closed it and sent a message', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    fake.failure = new BrowserHostError('no_tab', 'There is no tab tab1 in this chat.');
    await message(chat);
    expect(await calling).toMatchObject({
      outcome: 'user_sent_message',
      message: HANDOFF_MESSAGED_NO_TAB,
    });
  });

  it('frees a tab it could not give back on the next call, then asks again', async () => {
    const chat = await projectChat();
    const finish = async (cardId: string) =>
      decideApproval(t.db, t.workspaceId, cardId, {
        optionId: SPARK_ACTION_OPTION.confirm,
        scope: 'once',
      });
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const first = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    fake.failure = new BrowserHostError('failed', 'The browser did not answer.');
    await finish(first.id);
    expect(await calling).toMatchObject({ outcome: 'tab_gone' });
    fake.failure = null;
    const before = fake.requests.length;
    const again = chat.call('spark_browser_sign_in', { handOver: true });
    const second = await pendingCard(t);
    expect(second.id).not.toBe(first.id);
    await eventually(async () => handOvers().length === 4);
    expect(fake.requests[before]).toMatchObject({ op: 'hand_over', handoff: null });
    await finish(second.id);
    expect(await again).toMatchObject({ outcome: 'handed_back' });
  });

  it('forgets a tab it could not give back once the run ended', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    fake.failure = new BrowserHostError('failed', 'The browser did not answer.');
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.confirm,
      scope: 'once',
    });
    expect(await calling).toMatchObject({ outcome: 'tab_gone' });
    fake.failure = null;
    await chat.endAndStartAgain();
    await eventually(async () => fake.ops('end_run').length === 1);
    const before = handOvers().length;
    const again = chat.call('spark_browser_sign_in', { handOver: true });
    await pendingCard(t);
    await eventually(async () => handOvers().length > before);
    expect(handOvers()[before]!.handoff).not.toBeNull();
    recorded.stop();
    await again;
  });

  it('gives the same answer on the next call when the card could not be read', async () => {
    const chat = await projectChat();
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    const card = await pendingCard(t);
    await eventually(async () => handOvers().length === 1);
    const query = t.db.query.bind(t.db) as (...args: unknown[]) => Promise<unknown>;
    let failed = false;
    const reading = vi.spyOn(t.db, 'query').mockImplementation(((...args: unknown[]) => {
      if (!failed && handOvers().length === 2 && /FROM approvals/.test(String(args[0]))) {
        failed = true;
        return Promise.reject(new Error('The database went away.'));
      }
      return query(...args);
    }) as typeof t.db.query);
    await decideApproval(t.db, t.workspaceId, card.id, {
      optionId: SPARK_ACTION_OPTION.decline,
      scope: 'once',
    });
    await calling.catch(() => undefined);
    reading.mockRestore();
    expect(failed).toBe(true);
    const again = await chat.call('spark_browser_sign_in', { handOver: true });
    expect(again).toMatchObject({ outcome: 'cancelled' });
    const { rows } = await t.db.query('SELECT id FROM approvals');
    expect(rows).toHaveLength(1);
    expect(handOvers().at(-1)).toMatchObject({ handoff: null, releases: card.id });
  });

  it('frees the tab on the next call when the user answered while no call waited', async () => {
    const chat = await projectChat();
    const waiting = vi.spyOn(recorded.hooks.waiters, 'wait');
    const calling = chat.call('spark_browser_sign_in', { handOver: true });
    await pendingCard(t);
    await eventually(async () => waiting.mock.calls.length > 0);
    const now = Date.now;
    const later = vi.spyOn(Date, 'now').mockImplementation(() => now() + HANDOFF_WAIT_MS);
    expect(await calling).toMatchObject({ outcome: 'waiting_for_user' });
    later.mockRestore();
    await message(chat);
    expect(handOvers().at(-1)!.handoff).not.toBeNull();
    const next = await chat.call('spark_browser_sign_in', { handOver: true });
    expect(next).toMatchObject({ outcome: 'user_sent_message', tab: 'tab1' });
    expect(handOvers().at(-1)!.handoff).toBeNull();
  });
});
