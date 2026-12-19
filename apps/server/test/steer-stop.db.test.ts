import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listQueue } from '../src/persistence/chat-queue.ts';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import {
  claimMemberMessages,
  deferToNextTurn,
  deliverMemberMessages,
  getMemberMessage,
  insertMemberMessage,
  interruptForMessages,
  markUnreadAfterCrash,
  setMemberMessageStatus,
  settleRunMessages,
} from '../src/persistence/member-messages.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import { expireLeases } from './interruption-support.ts';
import type { ShotAnchor } from '../src/persistence/browser-screenshots.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

async function turn() {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const sent = await sendUserMessage(
    t.db,
    conversation.id,
    { id: randomUUID(), content: 'Fix the build' },
    { provider: 'fake' },
  );
  return { conversationId: conversation.id, runId: sent.run.id };
}

async function steer(conversationId: string, runId: string, status?: 'interrupting') {
  const id = randomUUID();
  await insertMemberMessage(t.db, {
    id,
    conversationId,
    runId,
    body: `message ${id.slice(0, 4)}`,
    urgency: 'now',
    ...(status ? { status } : {}),
  });
  return id;
}

async function agentEvent(runId: string, type: string, secondsAfterNow: number) {
  await t.db.query(
    `INSERT INTO run_events (run_id, seq, type, payload, created_at)
     VALUES ($1, (SELECT COALESCE(max(seq), 0) + 1 FROM run_events WHERE run_id = $1), $2, '{}',
       now() + make_interval(secs => $3))`,
    [runId, type, secondsAfterNow],
  );
}

async function stopRequested(runId: string, secondsAfterNow: number) {
  await t.db.query(
    'UPDATE runs SET cancel_requested_at = now() + make_interval(secs => $2) WHERE id = $1',
    [runId, secondsAfterNow],
  );
}

async function deliver(runId: string, anchor: ShotAnchor | null = null) {
  const claimed = await claimMemberMessages(t.db, runId, runId, true);
  const ids = claimed.map((message) => message.id);
  return deliverMemberMessages(t.db, ids, runId, anchor);
}

const status = async (id: string) => (await getMemberMessage(t.db, id))?.status;

describe('stopping a turn with messages sent to it', () => {
  it('marks a delivered message the agent never acted on as missed', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await deliver(runId);
    await agentEvent(runId, 'STEP_FINISHED', 5);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(id)).toBe('missed');
  });

  it('keeps a delivered message the agent went on to act on as delivered', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await deliver(runId);
    await agentEvent(runId, 'STEP_STARTED', 5);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(id)).toBe('delivered');
  });

  it('ignores agent steps from before the message arrived and reply text flushed at the stop', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await agentEvent(runId, 'STEP_STARTED', -5);
    await deliver(runId);
    await stopRequested(runId, 2);
    await agentEvent(runId, 'TEXT_MESSAGE_CONTENT', 5);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(id)).toBe('missed');
  });

  it('counts an answer the agent wrote before the stop as acting on it', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await deliver(runId);
    await agentEvent(runId, 'TEXT_MESSAGE_CONTENT', 1);
    await stopRequested(runId, 2);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(id)).toBe('delivered');
  });

  it('marks a send-now message still waiting as missed instead of starting a new turn', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(id)).toBe('missed');
  });

  it('leaves waiting messages alone when Spark stopped the turn to send a message first', async () => {
    const { conversationId, runId } = await turn();
    const interrupting = await steer(conversationId, runId, 'interrupting');
    const waiting = await steer(conversationId, runId);

    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(interrupting)).toBe('interrupting');
    expect(await status(waiting)).toBe('queued');
  });

  it('marks a message Spark was stopping the turn for missed when the user presses Stop', async () => {
    const { conversationId, runId } = await turn();
    const urgent = await steer(conversationId, runId);
    const waiting = await steer(conversationId, runId);
    expect(await interruptForMessages(t.db, [urgent], runId)).toBe(true);

    await stopRun(t.db, runId);
    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(urgent)).toBe('missed');
    expect(await status(waiting)).toBe('missed');
  });

  it('does not stop the turn for a message once Stop was requested', async () => {
    const { conversationId, runId } = await turn();
    const late = await steer(conversationId, runId);
    await stopRun(t.db, runId);

    expect(await interruptForMessages(t.db, [late], runId)).toBe(false);
    await settleRunMessages(t.db, runId, { stopped: true });

    expect(await status(late)).toBe('missed');
  });

  it('marks messages missed when Stop arrives after the interrupted turn already settled', async () => {
    const { conversationId, runId } = await turn();
    const urgent = await steer(conversationId, runId);
    const waiting = await steer(conversationId, runId);
    await interruptForMessages(t.db, [urgent], runId);
    await settleRunMessages(t.db, runId, { stopped: true });
    expect(await status(waiting)).toBe('queued');

    await stopRun(t.db, runId);

    expect(await status(urgent)).toBe('missed');
    expect(await status(waiting)).toBe('missed');
  });

  it('waits for a settling run before stopping one of its child runs', async () => {
    const { conversationId, runId } = await turn();
    const child = await t.db.query<{ id: string }>(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, parent_run_id,
         role)
       SELECT gen_random_uuid(), conversation_id, user_message_id, provider, 'running', id,
         'coordinator'
       FROM runs WHERE id = $1 RETURNING id`,
      [runId],
    );
    const childRunId = child.rows[0]!.id;
    const waiting = await steer(conversationId, childRunId);
    const holder = await t.db.connect();
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM runs WHERE id = $1 FOR UPDATE', [runId]);

    let stopped = false;
    const stopping = stopRun(t.db, childRunId).then(() => {
      stopped = true;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(stopped).toBe(false);
    } finally {
      await holder.query('COMMIT');
      holder.release();
    }
    await stopping;

    await settleRunMessages(t.db, childRunId, { stopped: true, topRunId: runId });
    expect(await status(waiting)).toBe('missed');
  });

  it('marks a waiting message missed at the moment Stop is pressed', async () => {
    const { conversationId, runId } = await turn();
    const waiting = await steer(conversationId, runId);

    await stopRun(t.db, runId);

    expect(await status(waiting)).toBe('missed');
  });

  it('reads the stored Stop when the turn ended before the worker saw it', async () => {
    const { conversationId, runId } = await turn();
    const handed = await steer(conversationId, runId);
    await claimMemberMessages(t.db, runId, runId, true);
    await stopRun(t.db, runId);

    await settleRunMessages(t.db, runId, { stopped: false, handed: [handed] });

    expect(await status(handed)).toBe('missed');
  });

  it('marks a message that reaches a stopped turn missed instead of deferring it', async () => {
    const { conversationId, runId } = await turn();
    await stopRun(t.db, runId);
    const afterStop = await steer(conversationId, runId);

    expect(await deferToNextTurn(t.db, runId)).toEqual({ nextTurn: [], missed: [afterStop] });
    expect(await status(afterStop)).toBe('missed');
  });

  it('keeps a prompted message delivered when recording it failed during the turn', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await claimMemberMessages(t.db, runId, runId, true);

    const at = new Date(Date.now() - 60_000);

    await settleRunMessages(t.db, runId, { stopped: false, accepted: [{ id, at }] });

    expect(await getMemberMessage(t.db, id)).toMatchObject({
      status: 'delivered',
      deliveredRunId: runId,
      deliveredAt: at.toISOString(),
    });
  });

  it('keeps a message the agent acted on delivered on Stop when its record was written only at run end', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await claimMemberMessages(t.db, runId, runId, true);
    await agentEvent(runId, 'STEP_STARTED', -20);
    await stopRequested(runId, -10);
    const at = new Date(Date.now() - 30_000);

    await settleRunMessages(t.db, runId, { stopped: true, accepted: [{ id, at }] });

    expect(await status(id)).toBe('delivered');
  });

  it('marks a delivered message missed when its prompt request failed and the agent took no step after it', async () => {
    const { conversationId, runId } = await turn();
    const unread = await steer(conversationId, runId);
    await deliver(runId);
    await agentEvent(runId, 'STEP_FINISHED', 5);

    await settleRunMessages(t.db, runId, { stopped: false, unknown: [unread] });

    expect(await getMemberMessage(t.db, unread)).toMatchObject({
      status: 'missed',
      delay: 'unanswered',
    });
  });

  it('keeps a delivered message whose prompt request failed after the agent acted on it', async () => {
    const { conversationId, runId } = await turn();
    const read = await steer(conversationId, runId);
    await deliver(runId);
    await agentEvent(runId, 'TOOL_CALL_START', 5);

    await settleRunMessages(t.db, runId, { stopped: false, unknown: [read] });

    expect(await status(read)).toBe('delivered');
  });

  it('hands nothing to the agent once the user pressed Stop', async () => {
    const { conversationId, runId } = await turn();
    const before = await steer(conversationId, runId);
    await stopRequested(runId, 0);
    const after = await steer(conversationId, runId);

    expect(await claimMemberMessages(t.db, runId, runId, false)).toEqual([]);

    expect((await getMemberMessage(t.db, before))?.handedAt).toBeUndefined();
    expect((await getMemberMessage(t.db, after))?.handedAt).toBeUndefined();
    await settleRunMessages(t.db, runId, { stopped: true });
    expect(await status(before)).toBe('missed');
    expect(await status(after)).toBe('missed');
  });

  it('still hands over what waits behind the message Spark stopped the turn for', async () => {
    const { conversationId, runId } = await turn();
    await steer(conversationId, runId, 'interrupting');
    await stopRequested(runId, 0);
    const waiting = await steer(conversationId, runId);

    const claimed = await claimMemberMessages(t.db, runId, runId, false);

    expect(claimed.map((message) => message.id)).toEqual([waiting]);
  });

  it('leaves every message alone when the worker settling the turn no longer holds its lease', async () => {
    const { conversationId, runId } = await turn();
    const lease = (await claimNextJob(t.db, 30))!;
    const handed = await steer(conversationId, runId);
    await claimMemberMessages(t.db, runId, runId, true);
    const waiting = await steer(conversationId, runId);
    await expireLeases(t, runId);

    await settleRunMessages(t.db, runId, { stopped: false, lease, accepted: [] });

    expect(await getMemberMessage(t.db, handed)).toMatchObject({ status: 'queued' });
    expect((await getMemberMessage(t.db, handed))?.handedAt).toEqual(expect.any(String));
    expect((await getMemberMessage(t.db, waiting))?.delay).toBeUndefined();
    await markUnreadAfterCrash(t.db, runId);
    expect(await status(handed)).toBe('missed');
    expect(await status(waiting)).toBe('queued');
  });

  it('still records a message its agent accepted when the worker settling the turn lost its lease', async () => {
    const { conversationId, runId } = await turn();
    const lease = (await claimNextJob(t.db, 30))!;
    const taken = await steer(conversationId, runId);
    await claimMemberMessages(t.db, runId, runId, true);
    await expireLeases(t, runId);
    const at = new Date();

    await settleRunMessages(t.db, runId, { stopped: false, lease, accepted: [{ id: taken, at }] });

    expect(await getMemberMessage(t.db, taken)).toMatchObject({
      status: 'delivered',
      deliveredAt: at.toISOString(),
    });
  });

  it('settles the turn’s messages for the worker that holds its lease', async () => {
    const { conversationId, runId } = await turn();
    const lease = (await claimNextJob(t.db, 30))!;
    const waiting = await steer(conversationId, runId);

    await settleRunMessages(t.db, runId, { stopped: false, lease });

    expect(await getMemberMessage(t.db, waiting)).toMatchObject({
      status: 'queued',
      delay: 'next_turn',
    });
  });

  it('is safe to run twice', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await settleRunMessages(t.db, runId, { stopped: true });
    await settleRunMessages(t.db, runId, { stopped: true });
    expect(await status(id)).toBe('missed');
  });
});

describe('where a message was taken in', () => {
  it('keeps the reply position it arrived at, and forgets it when sent back to waiting', async () => {
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    const anchor = { textOffset: 12, textBefore: 'Checking CI.', textHeld: 0 };

    const [claimed] = await deliver(runId, anchor);

    expect(claimed).toMatchObject({ id, status: 'delivered', ...anchor });
    expect(await getMemberMessage(t.db, id)).toMatchObject(anchor);

    await setMemberMessageStatus(t.db, [id], 'queued');
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'delivered', ...anchor });
  });
});

describe('a missed message', () => {
  it('starts the next turn with it at once when the chat is free, and only once', async () => {
    const app = localClient(createTestApp(t));
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await settleRunMessages(t.db, runId, { stopped: true });
    await t.db.query(`UPDATE runs SET status = 'cancelled', finished_at = now() WHERE id = $1`, [
      runId,
    ]);

    const resent = await app.send(
      'post',
      `/api/conversations/${conversationId}/steers/${id}/resend`,
    );
    expect(resent.status).toBe(202);
    expect(await getMemberMessage(t.db, id)).toBeNull();
    expect(await listQueue(t.db, conversationId)).toEqual([]);
    const next = await t.db.query('SELECT 1 FROM runs WHERE user_message_id = $1', [id]);
    expect(next.rowCount).toBe(1);

    const again = await app.send(
      'post',
      `/api/conversations/${conversationId}/steers/${id}/resend`,
    );
    expect(again.status).toBe(404);
  });

  it('queues it behind a turn that is already running', async () => {
    const app = localClient(createTestApp(t));
    const { conversationId, runId } = await turn();
    const id = await steer(conversationId, runId);
    await settleRunMessages(t.db, runId, { stopped: true });

    const resent = await app.send(
      'post',
      `/api/conversations/${conversationId}/steers/${id}/resend`,
    );
    expect(resent.status).toBe(202);
    expect((await listQueue(t.db, conversationId)).map((item) => item.id)).toEqual([id]);
  });

  it('can be taken back to edit, and only while it is missed', async () => {
    const app = localClient(createTestApp(t));
    const { conversationId, runId } = await turn();
    const waiting = await steer(conversationId, runId);

    const early = await app.send(
      'delete',
      `/api/conversations/${conversationId}/steers/${waiting}`,
    );
    expect(early.status).toBe(404);
    expect(await status(waiting)).toBe('queued');

    await settleRunMessages(t.db, runId, { stopped: true });
    const removed = await app.send(
      'delete',
      `/api/conversations/${conversationId}/steers/${waiting}`,
    );
    expect(removed.status).toBe(200);
    expect(await getMemberMessage(t.db, waiting)).toBeNull();
    expect(await listQueue(t.db, conversationId)).toEqual([]);
  });

  it('cannot be moved from another chat', async () => {
    const app = localClient(createTestApp(t));
    const { conversationId, runId } = await turn();
    const other = await turn();
    const id = await steer(conversationId, runId);
    await settleRunMessages(t.db, runId, { stopped: true });

    const moved = await app.send(
      'post',
      `/api/conversations/${other.conversationId}/steers/${id}/resend`,
    );
    expect(moved.status).toBe(404);
    expect(await status(id)).toBe('missed');
  });
});
