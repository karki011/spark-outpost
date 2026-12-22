import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_SETTLES } from '@spark-outpost/contracts';
import { startAgentCycleRun } from '../src/persistence/agent-cycle-runs.ts';
import { addToQueue } from '../src/persistence/chat-queue.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { openPlans, planOf } from '../src/persistence/thread-plans.ts';
import {
  isSettledThread,
  reopenThread,
  settledThreadTurns,
  settleThread,
  SETTLED_BEFORE_REPLY,
  type SettleOutcome,
} from '../src/persistence/thread-settle.ts';
import { markThreadStarted, threadRow } from '../src/persistence/threads.ts';
import { startRoundWith } from '../src/pr-follow-up/deps.ts';
import { SETTLED_LINE } from '../src/pr-follow-up/rounds.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { moveOpenThreads, openThreadLines } from '../src/threads/open-threads.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { askNow, fakeTarget, finishTurn, messageAsk, turnsOf } from './chat-ask-fixtures.ts';
import {
  PARENT_TITLE,
  parentChat,
  projectAt,
  startedPlan,
  THREE_PIECES,
  type ParentChat,
  type ThreadRecord,
} from './thread-plan-fixtures.ts';
import { emptyChat, turnIn } from './thread-fixtures.ts';
import { asksOf, endTask, taskOf } from './thread-report-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let parent: ParentChat;
let api: ThreadRecord;
let page: ThreadRecord;

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-thread-settle-')));
  parent = await parentChat(t, await projectAt(t, scratch, 'shop'));
  [api, page] = (await startedPlan(t, parent, THREE_PIECES)) as [ThreadRecord, ThreadRecord];
  await t.db.query('UPDATE profiles SET check_threads = false');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

const byUser = (threadId: string): Promise<SettleOutcome> =>
  settleThread(t.db, { threadId, by: 'user', reason: null, approvalId: null });

const byAgent = (threadId: string, parentId = parent.id): Promise<SettleOutcome> =>
  settleThread(t.db, {
    threadId,
    by: 'agent',
    reason: 'It is out of scope.',
    approvalId: null,
    only: { parentId, statuses: AGENT_SETTLES },
  });

const progressOf = async (threadId: string) =>
  (await planOf(t.db, parent.id)).find((piece) => piece.id === threadId)?.progress;

describe('settling a thread', () => {
  it('reads Done with who and why, keeps its report, and Reopen undoes it', async () => {
    await endTask(t, await taskOf(t, api.conversation_id));
    await deliveryPass(t.db, fakeTarget);
    const before = await threadRow(t.db, api.conversation_id);

    expect(await byAgent(api.conversation_id)).toMatchObject({
      kind: 'settled',
      parentId: parent.id,
      stopRunIds: [],
    });
    expect(await threadRow(t.db, api.conversation_id)).toMatchObject({
      status: 'done',
      settled: { by: 'agent', reason: 'It is out of scope.', approvalId: null },
      report: before!.report,
    });
    expect(await byUser(api.conversation_id)).toEqual({ kind: 'already', parentId: parent.id });

    expect(await reopenThread(t.db, api.conversation_id)).toBe(true);
    expect(await reopenThread(t.db, api.conversation_id)).toBe(false);
    const after = await threadRow(t.db, api.conversation_id);
    expect(after?.status).toBe(before!.status);
    expect(after?.settled).toBeUndefined();
  });

  it('tells the camp conversation for a day that the user settled a thread', async () => {
    await byUser(api.conversation_id);
    const about = async (now?: Date) =>
      (await openThreadLines(t.db, parent.id, now)).filter((line) =>
        line.includes(api.conversation_id),
      );

    expect(await about()).toEqual([
      expect.stringContaining('the user settled it before it reported'),
    ]);
    expect(await about(new Date(Date.now() + 25 * 60 * 60 * 1000))).toEqual([]);

    await reopenThread(t.db, api.conversation_id);
    expect(await about()).toEqual([expect.not.stringContaining('settled')]);
  });

  it('ends a working thread’s task without a report and names the turn to stop', async () => {
    const task = await taskOf(t, api.conversation_id);

    expect(await byUser(api.conversation_id)).toMatchObject({
      kind: 'settled',
      stopRunIds: [task.runId],
    });
    expect(await askNow(t, task.askId)).toMatchObject({
      state: 'no_reply',
      noReplyReason: SETTLED_BEFORE_REPLY,
    });
    expect(await settledThreadTurns(t.db)).toEqual([task.runId]);
    expect(await progressOf(api.conversation_id)).toBe('working');

    await finishTurn(t, task.runId, 'cancelled');
    expect(await settledThreadTurns(t.db)).toEqual([]);
    expect(await progressOf(api.conversation_id)).toBe('reported');
    await deliveryPass(t.db, fakeTarget);
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
  });

  it('does not send a report written after it, and keeps one written before it', async () => {
    const task = await taskOf(t, api.conversation_id);
    await endTask(t, task);
    await byUser(api.conversation_id);
    await deliveryPass(t.db, fakeTarget);
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);

    await endTask(t, await taskOf(t, page.conversation_id));
    await deliveryPass(t.db, fakeTarget);
    await byUser(page.conversation_id);
    expect(await asksOf(t, parent.id, 'report')).toHaveLength(1);
  });

  it('ends the task of a thread that moved to a continued chat', async () => {
    const task = await taskOf(t, api.conversation_id);
    const next = await emptyChat(t, 'Checkout rework (continued)');
    await moveOpenThreads(t.db, parent.id, next);
    await finishTurn(t, task.runId, 'succeeded', 'I looked at the endpoint.');
    expect(await byAgent(api.conversation_id, next)).toEqual({
      kind: 'refused',
      status: 'working',
    });

    await byUser(api.conversation_id);
    await deliveryPass(t.db, fakeTarget);

    expect((await askNow(t, task.askId)).state).toBe('no_reply');
    expect(await turnsOf(t, api.conversation_id)).toHaveLength(1);
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(true);
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
    expect(await asksOf(t, next, 'report')).toEqual([]);
  });

  it('takes a message its camp conversation queued out of the queue', async () => {
    const from = { id: parent.id, title: PARENT_TITLE };
    const ask = await messageAsk(t, from, api.conversation_id, 'Also add paging.', true);
    await addToQueue(t.db, api.conversation_id, {
      id: ask,
      content: 'Also add paging.',
      origin: 'chat',
    });
    const typed = randomUUID();
    await addToQueue(t.db, api.conversation_id, { id: typed, content: 'My own words.' });

    await byUser(api.conversation_id);

    expect((await askNow(t, ask)).state).toBe('no_reply');
    const { rows } = await t.db.query('SELECT id FROM chat_queue WHERE conversation_id = $1', [
      api.conversation_id,
    ]);
    expect(rows).toEqual([{ id: typed }]);

    await addToQueue(t.db, api.conversation_id, { id: typed, content: 'My own words.' });
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(true);
    await addToQueue(t.db, api.conversation_id, { id: randomUUID(), content: 'One more.' });
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(false);
  });

  it('does not keep a reopened thread Working for a message settling ended', async () => {
    await messageAsk(t, { id: parent.id, title: PARENT_TITLE }, api.conversation_id, 'Also docs?');
    expect((await threadRow(t.db, api.conversation_id))?.status).toBe('working');
    const outcome = await byUser(api.conversation_id);
    if (outcome.kind !== 'settled') throw new Error(outcome.kind);
    for (const runId of outcome.stopRunIds) await finishTurn(t, runId, 'cancelled');
    await reopenThread(t.db, api.conversation_id);
    await turnIn(t, api.conversation_id, 'succeeded');
    expect((await threadRow(t.db, api.conversation_id))?.status).toBe('done');
  });

  it('settles a Held thread, which then never starts and holds nothing back', async () => {
    expect(await byUser(page.conversation_id)).toMatchObject({ kind: 'settled', stopRunIds: [] });
    expect((await threadRow(t.db, page.conversation_id))?.status).toBe('done');
    expect(await progressOf(page.conversation_id)).toBe('reported');
    expect(await markThreadStarted(t.db, page.conversation_id, randomUUID())).toBe(false);

    await reopenThread(t.db, page.conversation_id);
    expect((await threadRow(t.db, page.conversation_id))?.status).toBe('held');
  });

  it('leaves no open plan once every thread is settled, started or not', async () => {
    for (const piece of await planOf(t.db, parent.id)) await byUser(piece.id);
    expect(await openPlans(t.db)).toEqual([]);
  });

  it('settles once when two calls race', async () => {
    const outcomes = await Promise.all([
      byUser(page.conversation_id),
      byUser(page.conversation_id),
    ]);
    expect(outcomes.map((outcome) => outcome.kind).toSorted()).toEqual(['already', 'settled']);
  });
});

describe('an agent settling', () => {
  it('is refused while the thread works, is Held, needs you, or still owes its report', async () => {
    expect(await byAgent(api.conversation_id)).toEqual({ kind: 'refused', status: 'working' });
    expect(await byAgent(page.conversation_id)).toEqual({ kind: 'refused', status: 'held' });

    await endTask(t, await taskOf(t, api.conversation_id));
    expect(await byAgent(api.conversation_id)).toEqual({ kind: 'refused', status: 'working' });

    const again = await sendUserMessage(
      t.db,
      api.conversation_id,
      { id: randomUUID(), content: 'Go on.' },
      { provider: 'fake' },
    );
    await deliveryPass(t.db, fakeTarget);
    await finishTurn(t, again.run.id, 'failed');
    expect(await byAgent(api.conversation_id)).toEqual({ kind: 'refused', status: 'needs_you' });
  });

  it('never reaches another chat’s thread or a chat that is not one', async () => {
    expect(await byAgent(api.conversation_id, randomUUID())).toEqual({ kind: 'missing' });
    expect(await byAgent(parent.id)).toEqual({ kind: 'missing' });
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(false);
  });
});

describe('a new turn in a settled thread', () => {
  it('reopens it when the user sends a message', async () => {
    await endTask(t, await taskOf(t, api.conversation_id));
    await deliveryPass(t.db, fakeTarget);
    await byUser(api.conversation_id);

    await sendUserMessage(
      t.db,
      api.conversation_id,
      { id: randomUUID(), content: 'One more thing.', source: 'ui' },
      { provider: 'fake' },
    );

    expect(await isSettledThread(t.db, api.conversation_id)).toBe(false);
    expect((await threadRow(t.db, api.conversation_id))?.status).toBe('working');
  });

  it('reopens it when the user’s message meets the turn that is still stopping', async () => {
    const task = await taskOf(t, api.conversation_id);
    await byUser(api.conversation_id);
    await t.db.query(
      `UPDATE runs SET status = 'running', cancel_requested_at = now() WHERE id = $1`,
      [task.runId],
    );
    const typed = { id: randomUUID(), content: 'Keep going.' };
    expect(await sendNow(t.db, api.conversation_id, typed, fakeTarget)).toBe('steering');
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(false);

    await byUser(api.conversation_id);
    await addToQueue(t.db, api.conversation_id, {
      id: randomUUID(),
      content: 'A report',
      origin: 'workflow',
    });
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(true);
    await addToQueue(t.db, api.conversation_id, { id: randomUUID(), content: 'And the docs.' });
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(false);
  });

  it('is not one a pull request follow-up starts', async () => {
    await endTask(t, await taskOf(t, api.conversation_id));
    await byUser(api.conversation_id);
    const watch = { id: randomUUID(), conversationId: api.conversation_id };
    await expect(startRoundWith(t.db, watch, 'Round 1', { provider: 'fake' })).rejects.toThrow(
      SETTLED_LINE,
    );
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(true);
    expect(await turnsOf(t, api.conversation_id)).toHaveLength(1);
  });

  it('is not one the agent starts on its own', async () => {
    await endTask(t, await taskOf(t, api.conversation_id));
    await byUser(api.conversation_id);
    expect(await startAgentCycleRun(t.db, api.conversation_id, { provider: 'fake' })).toBeNull();
    expect(await isSettledThread(t.db, api.conversation_id)).toBe(true);
  });
});
