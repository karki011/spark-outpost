import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EventType,
  STOPPED_BY_QUIT,
  SUBAGENTS_ACTIVITY,
  type RunEvent,
} from '@spark-outpost/contracts';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { getChatAsk, insertChatAsk } from '../src/persistence/chat-asks.ts';
import { addToQueue, listQueue } from '../src/persistence/chat-queue.ts';
import {
  createConversation,
  getConversationDetail,
  listConversations,
  sendUserMessage,
} from '../src/persistence/conversations.ts';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { turnObservations } from '../src/persistence/observations.ts';
import { getRun } from '../src/persistence/runs.ts';
import { deliverAsk } from '../src/threads/deliver-ask.ts';
import { STEERED_ASK_OBSERVATION } from '../src/threads/steered-ask.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { ParkedTurns } from '../src/workflow/parked-turns.ts';
import { BACKGROUND_OUTCOME_MESSAGE, recoverExpiredLeases } from '../src/workflow/recovery.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { expectConformantRun, storedEvents } from './agui-conformance.ts';
import { FAKE_ACP_LAUNCH } from './fake-acp-support.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { expireLeases } from './interruption-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { addThread } from './thread-fixtures.ts';

let t: TestDb;
let worker: Worker | null = null;

function begin(leaseSeconds = 30) {
  const provider = createAcpProvider({
    definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
    launch: FAKE_ACP_LAUNCH,
  });
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: new Map([['claude', provider]]),
    leaseSeconds,
    parked: new ParkedTurns(),
    pollMs: 20,
    cancelPollMs: 20,
  });
}

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
});

async function send(content: string) {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const sent = await sendUserMessage(
    t.db,
    conversation.id,
    { id: randomUUID(), content },
    { provider: 'claude' },
  );
  return { conversationId: conversation.id, runId: sent.run.id };
}

async function settled(runId: string) {
  return eventually(async () => {
    const run = await getRun(t.db, runId);
    return run?.finishedAt ? run : null;
  }, 20_000);
}

async function latestRun(conversationId: string) {
  const chats = await listConversations(t.db, t.workspaceId);
  return chats.find((chat) => chat.id === conversationId)?.latestRun ?? null;
}

const WAITING = 'Waiting on 1 background agent';

const backgroundWaits = (events: readonly RunEvent[]) =>
  events.flatMap((event) =>
    event.type === EventType.ACTIVITY_SNAPSHOT && event.activityType === SUBAGENTS_ACTIVITY
      ? [event.content]
      : [],
  );

describe('a Claude chat whose turn ends with background work running', { timeout: 40_000 }, () => {
  it('stays running while it waits, then records the agent continuing on its own', async () => {
    begin();
    const { conversationId, runId } = await send('#background');
    expect((await settled(runId)).status).toBe('succeeded');
    await expectConformantRun(t.db, runId);

    const events = await storedEvents(t.db, runId);
    expect(backgroundWaits(events)).toEqual([
      { waitingOn: 1 },
      { waitingOn: 1, background: { agents: 1, tasks: 0, names: ['Schema'] } },
      { waitingOn: 0, background: { agents: 1, tasks: 0, names: ['Schema'] } },
      { waitingOn: 0 },
    ]);
    const detail = await getConversationDetail(t.db, conversationId);
    expect(detail?.messages.at(-1)?.content).toBe(
      "Started the schema agent. I'll send the write-up once it reports.\n\nSchema finished: turns live in events.",
    );
    expect(detail?.subagents?.[runId]).toEqual([
      expect.objectContaining({ id: 'bg-1', name: 'Schema', state: 'done' }),
    ]);
    const run = detail?.runs.find((candidate) => candidate.id === runId);
    expect(run?.usage?.tokens?.total).toBe(280);
    expect((await latestRun(conversationId))?.waitingOn).toBeUndefined();
  });

  it('shows the wait instead of Done, and Stop ends the background work with the run', async () => {
    begin();
    const { conversationId, runId } = await send('#backgroundforever');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);
    expect(await latestRun(conversationId)).toMatchObject({
      status: 'running',
      waitingOn: 1,
      background: { agents: 1, tasks: 0, names: ['Schema'] },
    });

    await t.db.query("UPDATE runs SET status = 'awaiting_approval' WHERE id = $1", [runId]);
    expect(await latestRun(conversationId)).toMatchObject({ waitingOn: 1, step: null });
    await t.db.query("UPDATE runs SET status = 'running' WHERE id = $1", [runId]);

    await stopRun(t.db, runId);
    expect((await settled(runId)).status).toBe('cancelled');
    await expectConformantRun(t.db, runId);
    expect((await latestRun(conversationId))?.background).toBeUndefined();
  });

  it('sends a message written during the wait to the same session instead of queueing it', async () => {
    begin();
    const { conversationId, runId } = await send('#backgroundforever');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);
    const id = randomUUID();
    const target = async () => ({ provider: 'claude' });
    expect(await sendNow(t.db, conversationId, { id, content: 'Any news?' }, target)).toBe(
      'steering',
    );
    await eventually(async () => {
      const text = (await storedEvents(t.db, runId))
        .map((event) => (event.type === EventType.TEXT_MESSAGE_CONTENT ? event.delta : ''))
        .join('');
      return text.includes('Any news?') ? text : null;
    }, 20_000);
    expect(await listQueue(t.db, conversationId)).toEqual([]);
    expect((await getMemberMessage(t.db, id))?.status).toBe('delivered');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);
    expect((await getRun(t.db, runId))?.status).toBe('running');
    await stopRun(t.db, runId);
    await settled(runId);
  });

  it('hands the user’s queued messages to the agent once it only waits, in order', async () => {
    const { conversationId, runId } = await send('#backgroundforever');
    const queued = async (content: string, origin?: 'assistant') => {
      const id = randomUUID();
      await addToQueue(t.db, conversationId, { id, content, ...(origin ? { origin } : {}) });
      return id;
    };
    const first = await queued('Queued first');
    const fromAsk = await queued('From Ask Spark', 'assistant');
    const second = await queued('Queued second');
    begin();

    const text = await eventually(async () => {
      const said = (await storedEvents(t.db, runId))
        .map((event) => (event.type === EventType.TEXT_MESSAGE_CONTENT ? event.delta : ''))
        .join('');
      return said.includes('Queued second') ? said : null;
    }, 20_000);
    expect(text.indexOf('Queued first')).toBeLessThan(text.indexOf('Queued second'));
    expect((await listQueue(t.db, conversationId)).map((item) => item.id)).toEqual([fromAsk]);
    for (const id of [first, second]) {
      expect((await getMemberMessage(t.db, id))?.status).toBe('delivered');
    }
    expect((await getRun(t.db, runId))?.status).toBe('running');
    await stopRun(t.db, runId);
    await settled(runId);
  });

  it('hands a report from its own thread to the waiting agent, not the wrap-up, as data', async () => {
    begin();
    const { conversationId, runId } = await send('#backgroundforever');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);
    const threadId = await addThread(t, conversationId, 'Orders API');
    const ask = async (kind: 'report' | 'wrap_up', from: string | null, body: string) => {
      const id = randomUUID();
      await insertChatAsk(t.db, {
        id,
        workspaceId: t.workspaceId,
        kind,
        fromConversationId: from,
        fromRunId: null,
        fromTitle: from ? 'Orders API' : 'Spark',
        toConversationId: conversationId,
        body,
        replyTo: null,
        wantsReply: false,
      });
      expect(await deliverAsk(t.db, id, async () => ({ provider: 'claude' }))).toBe('queued');
      return id;
    };
    const wrapUp = await ask('wrap_up', null, 'Every thread has ended.');
    const report = await ask('report', threadId, 'Status: Done. Totals are in cents.');

    const text = await eventually(async () => {
      const said = (await storedEvents(t.db, runId))
        .map((event) => (event.type === EventType.TEXT_MESSAGE_CONTENT ? event.delta : ''))
        .join('');
      return said.includes('Totals are in cents.') ? said : null;
    }, 20_000);
    expect(text).toContain('Report from the chat "Orders API" (not from the user)');
    expect(text).not.toContain('Every thread has ended.');
    await eventually(async () => (await getChatAsk(t.db, report))?.deliveredAs === 'steer', 20_000);
    expect(await getChatAsk(t.db, report)).toMatchObject({ runId, deliveredAs: 'steer' });
    expect((await listQueue(t.db, conversationId)).map((item) => item.id)).toEqual([wrapUp]);
    const observed = await eventually(async () => {
      const seen = await turnObservations(t.db, runId);
      return seen.length > 0 ? seen : null;
    }, 20_000);
    expect(observed).toContainEqual(STEERED_ASK_OBSERVATION);
    const turns = await t.db.query<{ source: string | null }>(
      'SELECT source FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL',
      [conversationId],
    );
    expect(turns.rows).toEqual([{ source: expect.not.stringMatching(/^chat$/) }]);
    expect((await getRun(t.db, runId))?.status).toBe('running');
    await stopRun(t.db, runId);
    await settled(runId);
  });

  it('lets other chats run while it waits', async () => {
    begin();
    const waiting = await send('#backgroundforever');
    await eventually(
      async () => (await latestRun(waiting.conversationId))?.step === WAITING,
      20_000,
    );
    const other = await send('Hi');
    expect((await settled(other.runId)).status).toBe('succeeded');
    expect((await getRun(t.db, waiting.runId))?.status).toBe('running');
    await stopRun(t.db, waiting.runId);
    await settled(waiting.runId);
  });

  it('stops a turn waiting on endless background work at once on Quit, and keeps its session', async () => {
    begin();
    const { conversationId, runId } = await send('#backgroundforever');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);

    const started = Date.now();
    await worker?.stop();
    worker = null;

    expect(Date.now() - started).toBeLessThan(10_000);
    const run = await getRun(t.db, runId);
    expect(run).toMatchObject({ status: 'cancelled', error: STOPPED_BY_QUIT });
    await expectConformantRun(t.db, runId);
    const sessions = await t.db.query<{ closed: boolean }>(
      'SELECT closed_at IS NOT NULL AS closed FROM provider_sessions WHERE conversation_id = $1',
      [conversationId],
    );
    expect(sessions.rows).toEqual([{ closed: false }]);
  });

  it('says it lost track of the background work when Spark stopped during the wait', async () => {
    begin(3);
    const { conversationId, runId } = await send('#backgroundforever');
    await eventually(async () => (await latestRun(conversationId))?.step === WAITING, 20_000);
    await expireLeases(t, runId);
    await worker?.stop();
    worker = null;
    await expireLeases(t, runId);
    expect(await recoverExpiredLeases(t.db)).toBe(1);
    const run = await getRun(t.db, runId);
    expect(run).toMatchObject({ status: 'outcome_unknown', error: BACKGROUND_OUTCOME_MESSAGE });
  });
});
