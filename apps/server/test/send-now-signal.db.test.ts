import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SUBAGENTS_ACTIVITY } from '@spark-outpost/contracts';
import { addToQueue } from '../src/persistence/chat-queue.ts';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { listen, type NotificationListener } from '../src/persistence/notifications.ts';
import { dispatchRunSignal, RUN_SIGNAL_CHANNEL } from '../src/persistence/run-signals.ts';
import { requestCancel } from '../src/persistence/runs.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import type { RunInbox } from '../src/run-store/run-inbox.ts';
import type { ProviderMessage, SteerOutcome } from '../src/providers/provider.ts';
import type { MemberInbox } from '../src/workflow/member-inbox.ts';
import { openMemberInbox } from '../src/workflow/member-inbox.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { steeredTurn, steerSent, type SteeredChat } from './steer-inbox-support.ts';
import { createTestDb, eventually, testDatabaseUrl, type TestDb } from './support.ts';

const NEVER_MS = 60_000;

let t: TestDb;
let listener: NotificationListener | null = null;
const opened: MemberInbox[] = [];

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((inbox) => inbox.dispose(true)));
  await listener?.close();
  listener = null;
  await t.cleanup();
});

async function listening() {
  listener = await listen(testDatabaseUrl(), RUN_SIGNAL_CHANNEL, dispatchRunSignal);
}

function open(chat: SteeredChat, pollMs: number, store: RunInbox = pgRunStore(t.db)) {
  const read: string[] = [];
  const inbox = openMemberInbox(store, {
    conversationId: chat.conversationId,
    runId: chat.runId,
    topRunId: chat.runId,
    pollMs,
    answerWaitMs: 30,
    append: async () => null,
  });
  opened.push(inbox);
  const attach = (answer: SteerOutcome = true) =>
    inbox.attach(async (message: ProviderMessage) => {
      read.push(typeof message === 'string' ? message : message.text);
      return answer;
    });
  return { inbox, read, attach };
}

const timesRead = (read: readonly string[], text: string) =>
  read.filter((message) => message.includes(text)).length;

const statusOf = async (id: string) => (await getMemberMessage(t.db, id))?.status;

const until = (done: () => Promise<boolean> | boolean) =>
  eventually(async () => ((await done()) ? true : null));

describe('a message sent now to a running turn', () => {
  it('reaches the agent on the signal, without waiting for the poll', async () => {
    await listening();
    const chat = await steeredTurn(t);
    const { read, attach } = open(chat, NEVER_MS);
    attach();

    const id = await steerSent(t, chat.conversationId, 'Use pnpm');
    await until(async () => (await statusOf(id)) === 'delivered');
    expect(timesRead(read, 'Use pnpm')).toBe(1);
  });

  it('is read as soon as the agent can take messages', async () => {
    const chat = await steeredTurn(t);
    const { read, attach } = open(chat, NEVER_MS);
    const id = await steerSent(t, chat.conversationId, 'Use pnpm');
    attach();

    await until(async () => (await statusOf(id)) === 'delivered');
    expect(timesRead(read, 'Use pnpm')).toBe(1);
  });

  it('is not missed when it arrives while the inbox is being checked', async () => {
    await listening();
    const chat = await steeredTurn(t);
    const store = pgRunStore(t.db);
    let checks = 0;
    let finishCheck: () => void = () => undefined;
    const checked = new Promise<void>((resolve) => {
      finishCheck = resolve;
    });
    const slow: RunInbox = {
      ...store,
      claimMessages: async (...claim) => {
        const claimed = await store.claimMessages(...claim);
        checks += 1;
        if (checks === 1) await checked;
        return claimed;
      },
    };
    const { read, attach } = open(chat, NEVER_MS, slow);
    attach();
    await until(() => checks === 1);

    let id: string;
    try {
      id = await steerSent(t, chat.conversationId, 'Use pnpm');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(read).toEqual([]);
    } finally {
      finishCheck();
    }

    await until(async () => (await statusOf(id)) === 'delivered');
    expect(timesRead(read, 'Use pnpm')).toBe(1);
  });

  it('still arrives through the poll when the signal is lost', async () => {
    const chat = await steeredTurn(t);
    const { read, attach } = open(chat, 40);
    attach();
    await new Promise((resolve) => setTimeout(resolve, 60));

    const id = await steerSent(t, chat.conversationId, 'Use pnpm');
    await until(async () => (await statusOf(id)) === 'delivered');
    expect(timesRead(read, 'Use pnpm')).toBe(1);
  });

  it('is read once when many signals and polls arrive together', async () => {
    await listening();
    const chat = await steeredTurn(t);
    const { read, attach } = open(chat, 5);
    attach();

    const ids = await Promise.all(
      ['apples', 'pears', 'plums'].map((text) => steerSent(t, chat.conversationId, text)),
    );
    for (let i = 0; i < 20; i += 1) dispatchRunSignal(chat.runId);
    for (const id of ids) await until(async () => (await statusOf(id)) === 'delivered');
    for (const text of ['apples', 'pears', 'plums']) expect(timesRead(read, text)).toBe(1);
  });

  it('does not reach the agent once the user pressed Stop', async () => {
    await listening();
    const chat = await steeredTurn(t);
    const { read, attach } = open(chat, NEVER_MS);
    const id = await steerSent(t, chat.conversationId, 'Use pnpm');
    await requestCancel(t.db, chat.runId);
    attach();
    dispatchRunSignal(chat.runId);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(read).toEqual([]);
    expect(await statusOf(id)).toBe('queued');
  });
});

describe('a message queued while a turn runs', () => {
  const queue = async (chat: SteeredChat) => {
    const id = randomUUID();
    await addToQueue(t.db, chat.conversationId, { id, content: 'And the docs' });
    return id;
  };
  const waitsOn = (chat: SteeredChat, waitingOn: number) =>
    t.db.query(
      `INSERT INTO run_events (run_id, seq, type, payload)
       SELECT $1, COALESCE(MAX(seq), 0) + 1, 'ACTIVITY_SNAPSHOT', $2 FROM run_events WHERE run_id = $1`,
      [
        chat.runId,
        {
          type: 'ACTIVITY_SNAPSHOT',
          messageId: SUBAGENTS_ACTIVITY,
          activityType: SUBAGENTS_ACTIVITY,
          content: { waitingOn, background: { agents: 0, tasks: 1, names: [] } },
        },
      ],
    );

  it('goes to an agent that only waits at once', async () => {
    await listening();
    const chat = await steeredTurn(t);
    await waitsOn(chat, 1);
    const { read, attach } = open(chat, NEVER_MS);
    attach();

    await queue(chat);
    await until(() => timesRead(read, 'And the docs') === 1);
  });

  it('stays in the queue while the agent continues by itself, until it is sent now', async () => {
    await listening();
    const chat = await steeredTurn(t);
    await waitsOn(chat, 1);
    await waitsOn(chat, 0);
    const { read, attach } = open(chat, 10);
    attach();

    const id = await queue(chat);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(read).toEqual([]);

    await sendNow(t.db, chat.conversationId, { id }, async () => ({ provider: 'fake' }));
    await until(() => timesRead(read, 'And the docs') === 1);
  });

  it('is left for the next turn, without a stop, when the agent finished as it arrived', async () => {
    await listening();
    const chat = await steeredTurn(t);
    const { inbox, read, attach } = open(chat, NEVER_MS);
    attach(false);
    const id = await steerSent(t, chat.conversationId, 'One more thing');
    await until(() => timesRead(read, 'One more thing') === 1);
    inbox.ended?.();
    await inbox.dispose();

    const { rows } = await t.db.query('SELECT cancel_requested_at FROM runs WHERE id = $1', [
      chat.runId,
    ]);
    expect(rows).toEqual([{ cancel_requested_at: null }]);
    expect(await getMemberMessage(t.db, id)).toMatchObject({
      status: 'queued',
      delay: 'next_turn',
    });
  });
});
