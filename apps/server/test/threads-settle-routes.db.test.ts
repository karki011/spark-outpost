import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SettleThreadResponse } from '@spark-outpost/contracts';
import { SETTLED_BEFORE_REPLY, settleThread } from '../src/persistence/thread-settle.ts';
import { targetChat, targetRefusal, SEND_REFUSALS } from '../src/threads/asks.ts';
import { deliverAsk } from '../src/threads/deliver-ask.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { NOT_A_THREAD, stopSettledTurns } from '../src/threads/settle.ts';
import { createTestApp, localClient } from './app-support.ts';
import { askNow, fakeTarget, finishTurn, messageAsk, turnsOf } from './chat-ask-fixtures.ts';
import { emptyChat } from './thread-fixtures.ts';
import {
  PARENT_TITLE,
  parentChat,
  projectAt,
  startedPlan,
  THREE_PIECES,
  type ParentChat,
  type ThreadRecord,
} from './thread-plan-fixtures.ts';
import { asksOf, endTask, taskOf } from './thread-report-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;
let scratch: string;
let parent: ParentChat;
let api: string;
let page: string;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t);
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-settle-routes-')));
  parent = await parentChat(t, await projectAt(t, scratch, 'shop'));
  const [first, second] = (await startedPlan(t, parent, THREE_PIECES)) as [
    ThreadRecord,
    ThreadRecord,
  ];
  api = first.conversation_id;
  page = second.conversation_id;
  await t.db.query('UPDATE profiles SET check_threads = false');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

const pass = () => deliveryPass(t.db, fakeTarget);

async function post(
  threadId: string,
  what: 'settle' | 'reopen',
  status = 200,
): Promise<SettleThreadResponse> {
  const response = await localClient(app)
    .send('post', `/api/threads/${threadId}/${what}`, {})
    .expect(status);
  return response.body as SettleThreadResponse;
}

async function threadAudit(runId: string): Promise<Record<string, unknown>[]> {
  const { rows } = await t.db.query<{ payload: Record<string, unknown> }>(
    `SELECT payload FROM run_protocol_log WHERE run_id = $1 AND method = 'spark/thread'
       AND payload->>'event' IN ('thread_settled', 'thread_reopened') ORDER BY seq`,
    [runId],
  );
  return rows.map((row) => row.payload);
}

describe('settling a thread as the user', () => {
  it('stops the turn of a working thread, reads Done and sends no report', async () => {
    const task = await taskOf(t, api);

    const settled = await post(api, 'settle');

    expect(settled).toMatchObject({
      parentId: parent.id,
      thread: { id: api, status: 'done', settled: { by: 'user', reason: null, approvalId: null } },
    });
    const [turn] = await turnsOf(t, api);
    expect(turn!.status === 'cancelled' || turn!.cancel_requested_at !== null).toBe(true);
    await finishTurn(t, task.runId, 'cancelled');
    await pass();
    expect(await asksOf(t, parent.id, 'report')).toEqual([]);
    expect(await threadAudit(task.runId)).toEqual([
      {
        event: 'thread_settled',
        parent: { id: parent.id, title: PARENT_TITLE },
        thread: { id: api, title: 'Orders API' },
        by: 'user',
      },
    ]);
  });

  it('answers the same row twice and audits it once', async () => {
    const { runId } = await taskOf(t, api);
    const first = await post(api, 'settle');
    const second = await post(api, 'settle');

    expect(second.thread.settled).toEqual(first.thread.settled);
    expect(await threadAudit(runId)).toHaveLength(1);
  });

  it('starts what waited on it once its turn has ended', async () => {
    const task = await taskOf(t, api);
    await post(api, 'settle');
    await finishTurn(t, task.runId, 'cancelled');
    await pass();
    expect(await turnsOf(t, page)).toHaveLength(1);
  });

  it('settles a Held thread, and Reopen returns it to Held', async () => {
    expect((await post(page, 'settle')).thread.status).toBe('done');
    expect(await turnsOf(t, page)).toEqual([]);

    const reopened = await post(page, 'reopen');

    expect(reopened.thread.status).toBe('held');
    expect(reopened.thread.settled).toBeUndefined();
    expect((await post(page, 'reopen')).thread.status).toBe('held');
  });

  it('works on a thread whose camp conversation was deleted', async () => {
    await endTask(t, await taskOf(t, api));
    await pass();
    await t.db.query(
      'UPDATE threads SET parent_conversation_id = NULL WHERE conversation_id = $1',
      [api],
    );

    expect(await post(api, 'settle')).toMatchObject({
      parentId: null,
      thread: { status: 'done', settled: { by: 'user' } },
    });
    expect((await post(api, 'reopen')).thread.settled).toBeUndefined();
  });

  it('refuses a chat that is not a thread and one that does not exist', async () => {
    const refused = await localClient(app)
      .send('post', `/api/threads/${await emptyChat(t, 'Billing export')}/settle`, {})
      .expect(409);
    expect(refused.body.error).toBe(NOT_A_THREAD);
    await post(parent.id, 'reopen', 409);
    await post(randomUUID(), 'settle', 404);
    await post(randomUUID(), 'reopen', 404);
  });

  it('stops a turn left behind when Spark ended between settling and stopping', async () => {
    const { runId } = await taskOf(t, api);
    await settleThread(t.db, { threadId: api, by: 'user', reason: null, approvalId: null });

    expect(await stopSettledTurns(t.db)).toBe(1);

    const turn = (await turnsOf(t, api)).find((each) => each.id === runId)!;
    expect(turn.status === 'cancelled' || turn.cancel_requested_at !== null).toBe(true);
    expect(await stopSettledTurns(t.db)).toBe(0);
  });
});

describe('messages to a settled thread', () => {
  it('are refused before they are sent', async () => {
    await post(api, 'settle');
    const to = await targetChat(t.db, t.workspaceId, parent.id, api);
    expect(targetRefusal(parent.id, to)).toBe(SEND_REFUSALS.settled);
  });

  it('end quietly from the camp conversation, and as No reply for any other chat', async () => {
    await finishTurn(t, (await taskOf(t, api)).runId, 'succeeded', 'Done.');
    await post(api, 'settle');
    const from = { id: await emptyChat(t, 'Billing export'), title: 'Billing export' };
    const own = await messageAsk(
      t,
      { id: parent.id, title: PARENT_TITLE },
      api,
      'Rename it.',
      true,
    );
    const other = await messageAsk(t, from, api, 'Any news?', true);

    await deliverAsk(t.db, own, fakeTarget);
    await deliverAsk(t.db, other, fakeTarget);

    expect(await askNow(t, own)).toMatchObject({
      state: 'no_reply',
      noReplyReason: SETTLED_BEFORE_REPLY,
    });
    expect((await askNow(t, other)).state).toBe('no_reply');
    expect(await asksOf(t, parent.id, 'reply')).toEqual([]);
    const [reply] = await asksOf(t, from.id, 'reply');
    expect(reply?.body).toBe(`No reply: ${SETTLED_BEFORE_REPLY}`);
    expect(await turnsOf(t, api)).toHaveLength(1);
  });
});
