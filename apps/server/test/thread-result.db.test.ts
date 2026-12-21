import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { waitingAsksWithEndedTurn } from '../src/persistence/chat-asks.ts';
import { addToQueue } from '../src/persistence/chat-queue.ts';
import { getRun } from '../src/persistence/runs.ts';
import { threadRows } from '../src/persistence/threads.ts';
import { NOT_A_TASK_TURN } from '../src/spark-mcp/tools/thread-result-tool.ts';
import { threadNeeds } from '../src/threads/availability.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { sendReport } from '../src/threads/reports.ts';
import { RESULT_NUDGE } from '../src/threads/result-nudge.ts';
import { askNow, fakeTarget, finishTurn, turnsOf } from './chat-ask-fixtures.ts';
import { recordedHooks, startSparkTools, type RecordedHooks } from './spark-mcp-support.ts';
import { addThread } from './thread-fixtures.ts';
import { parentChat, projectAt, userTurn, type ParentChat } from './thread-plan-fixtures.ts';
import { asksOf, reportOn, startTask, type StartedTask } from './thread-report-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let parent: ParentChat;
let api: StartedTask;
let recorded: RecordedHooks;

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-thread-result-')));
  parent = await parentChat(t, await projectAt(t, scratch, 'shop'));
  api = await startTask(t, await addThread(t, parent.id, 'Orders API'));
});

afterEach(async () => {
  recorded.stop();
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

const pass = () => deliveryPass(t.db, fakeTarget);

async function nudgeTurns() {
  const { rows } = await t.db.query<{ id: string; content: string }>(
    `SELECT r.id, m.content FROM runs r JOIN messages m ON m.id = r.user_message_id
     WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL AND r.id <> $2
     ORDER BY r.created_at`,
    [api.id, api.runId],
  );
  return rows;
}

async function stateResult(runId: string, args: Record<string, unknown>) {
  const tools = await startSparkTools(t, {
    conversationId: api.id,
    runId,
    actions: recorded.hooks,
  });
  try {
    return await tools.call('spark_thread_result', args);
  } finally {
    await tools.close();
  }
}

describe('spark_thread_result', () => {
  it('is offered only on a thread’s task turn, until its report is sent', async () => {
    const session = { conversationId: api.id, runId: api.runId };
    expect((await threadNeeds(t.db, session)).thread_result).toBe(true);
    const parentRun = await userTurn(t, parent.id, 'Carry on.', 'auto');
    expect(
      (await threadNeeds(t.db, { conversationId: parent.id, runId: parentRun })).thread_result,
    ).toBe(false);

    await finishTurn(t, api.runId, 'succeeded', 'Result: done\nChanged: The route.');
    await pass();

    expect((await threadNeeds(t.db, session)).thread_result).toBe(false);
  });

  it('is preferred over the reply, and request_review reads Ready for review', async () => {
    const stated = await stateResult(api.runId, {
      outcome: 'request_review',
      summary: 'Reviewed the orders endpoint.',
      risks: 'The old total field is gone.',
    });
    expect(stated.isError).toBe(false);
    await finishTurn(t, api.runId, 'succeeded', 'Result: partial\nChanged: Half.');

    await pass();

    expect(await reportOn(t, api.id)).toMatchObject({
      result: 'request_review',
      status: 'ready_for_review',
      changed: 'Half.',
      risks: 'The old total field is gone.',
    });
    const [row] = await threadRows(t.db, parent.id);
    expect(row?.status).toBe('ready_for_review');
    expect(await nudgeTurns()).toEqual([]);
  });

  it('is refused outside a task turn', async () => {
    await finishTurn(t, api.runId, 'succeeded', 'Result: done\nChanged: The route.');
    await pass();

    const refused = await stateResult(api.runId, { outcome: 'done', summary: 'Again.' });

    expect(refused).toMatchObject({ isError: true, text: NOT_A_TASK_TURN });
  });
});

describe('a task turn that ends without its report', () => {
  it('is asked twice in the same chat, once per ended turn, then reported', async () => {
    await finishTurn(t, api.runId, 'succeeded', 'I added the route and its test.');

    await pass();
    await pass();

    const [first, ...more] = await nudgeTurns();
    expect(more).toEqual([]);
    expect(first?.content).toBe(RESULT_NUDGE);
    expect(await getRun(t.db, first!.id)).toMatchObject({ sparkNote: true });
    expect((await getRun(t.db, api.runId))?.sparkNote).toBeUndefined();
    expect((await turnsOf(t, api.id)).at(-1)).toMatchObject({ source: 'chat' });
    expect(await askNow(t, api.askId)).toMatchObject({ state: 'waiting', runId: first!.id });
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
    expect(
      (await threadNeeds(t.db, { conversationId: api.id, runId: first!.id })).thread_result,
    ).toBe(true);

    await finishTurn(t, first!.id, 'succeeded', 'Still working on the summary.');
    await pass();
    const second = (await nudgeTurns())[1]!;
    await finishTurn(t, second.id, 'succeeded', 'Changed: Added GET /orders.');
    await pass();
    await pass();

    expect(await nudgeTurns()).toHaveLength(2);
    const report = await reportOn(t, api.id);
    expect(report?.changed).toBe('Added GET /orders.');
    expect(report?.said).toContain('I added the route and its test.');
    expect(await askNow(t, api.askId)).toMatchObject({ state: 'replied' });
    expect(await asksOf(t, parent.id, 'report')).toHaveLength(1);
  });

  it('is asked once and not reported when passes run at the same time', async () => {
    await finishTurn(t, api.runId, 'succeeded', 'I added the route.');

    await Promise.all([pass(), pass(), pass()]);
    await pass();

    expect(await nudgeTurns()).toHaveLength(1);
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
    expect(await askNow(t, api.askId)).toMatchObject({ state: 'waiting' });
  });

  it('is not reported from a turn the task has moved on from', async () => {
    await finishTurn(t, api.runId, 'succeeded', 'I added the route.');
    const [stale] = await waitingAsksWithEndedTurn(t.db, ['task']);
    await pass();

    expect(await sendReport(t.db, stale!)).toBeNull();
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
  });

  it('is reported once a nudge turn states the result', async () => {
    await finishTurn(t, api.runId, 'succeeded', 'I added the route.');
    await pass();
    const [nudge] = await nudgeTurns();
    await finishTurn(t, nudge!.id, 'succeeded', 'Result: done\nChanged: Added GET /orders.');

    await pass();

    expect(await nudgeTurns()).toHaveLength(1);
    expect(await reportOn(t, api.id)).toMatchObject({ result: 'done', reason: null });
  });

  it('is never asked again after the user stopped it or it failed', async () => {
    await finishTurn(t, api.runId, 'cancelled', 'I added the route.');

    await pass();

    expect(await nudgeTurns()).toEqual([]);
    expect(await reportOn(t, api.id)).toMatchObject({ status: 'needs_you' });
  });

  it('is reported at once when the user already queued a message in the thread', async () => {
    await addToQueue(t.db, api.id, { id: randomUUID(), content: 'Also add a currency.' });
    await finishTurn(t, api.runId, 'succeeded', 'I added the route.');

    await pass();

    expect((await nudgeTurns()).every((turn) => turn.content !== RESULT_NUDGE)).toBe(true);
    expect(await asksOf(t, parent.id, 'report')).toHaveLength(1);
  });
});
