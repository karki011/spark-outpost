import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WORKFLOW_LANE } from '../src/persistence/chat-turns.ts';
import { addToQueue, listQueue } from '../src/persistence/chat-queue.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { requestCancel } from '../src/persistence/runs.ts';
import { drainQueue } from '../src/workflow/queue-drain.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const send = (conversationId: string, id: string, content: string) =>
  localClient(createTestApp(t)).send('post', `/api/conversations/${conversationId}/messages`, {
    id,
    content,
  });

const finish = (runId: string, status = 'succeeded') =>
  t.db.query('UPDATE runs SET status = $2 WHERE id = $1', [runId, status]);

async function turns(conversationId: string) {
  const { rows } = await t.db.query<{ id: string; content: string; status: string }>(
    `SELECT r.id, m.content, r.status FROM runs r JOIN messages m ON m.id = r.user_message_id
     WHERE r.conversation_id = $1 ORDER BY r.created_at`,
    [conversationId],
  );
  return rows;
}

async function queueOne(conversationId: string, content: string) {
  const id = randomUUID();
  await addToQueue(t.db, conversationId, { id, content });
  return id;
}

const queued = async (conversationId: string) =>
  (await listQueue(t.db, conversationId)).map((item) => item.content);

describe('an ordinary send at the moment a turn ends', () => {
  it('waits behind the queued message that just started, and runs after it', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'Queued');
    await finish(runId);
    await drainQueue(t.db, conversationId, target);

    const sent = await send(conversationId, randomUUID(), 'Typed');
    expect(sent.status).toBe(202);
    expect(sent.body).toMatchObject({ outcome: 'queued', queue: [{ content: 'Typed' }] });
    const [, second] = await turns(conversationId);
    expect(second).toMatchObject({ content: 'Queued', status: 'queued' });

    await finish(second!.id);
    await drainQueue(t.db, conversationId, target);
    expect((await turns(conversationId)).map((turn) => turn.content)).toEqual([
      'First',
      'Queued',
      'Typed',
    ]);
  });

  it('lets the message queued before it go first when no turn has started yet', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'Queued');
    await finish(runId);

    expect((await send(conversationId, randomUUID(), 'Typed')).status).toBe(202);
    expect((await turns(conversationId)).map((turn) => turn.content)).toEqual(['First', 'Queued']);
    expect(await queued(conversationId)).toEqual(['Typed']);
  });

  it('starts one turn when the queue and the send race', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { conversationId, runId } = await startChat(t, 'First');
      await queueOne(conversationId, 'Queued');
      await finish(runId);
      await Promise.all([
        drainQueue(t.db, conversationId, target),
        send(conversationId, randomUUID(), 'Typed'),
      ]);
      const active = (await turns(conversationId)).filter((turn) => turn.status === 'queued');
      expect(active.map((turn) => turn.content)).toEqual(['Queued']);
      expect(await queued(conversationId)).toEqual(['Typed']);
    }
  });

  it('starts a turn at once when nothing runs or waits', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await finish(runId);
    const sent = await send(conversationId, randomUUID(), 'Typed');
    expect(sent.status).toBe(201);
    expect(sent.body.run.status).toBe('queued');
  });
});

describe('a send that arrives twice', () => {
  it('keeps one queued message, and answers with its turn once it was sent', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    const id = randomUUID();
    expect((await send(conversationId, id, 'Typed')).status).toBe(202);
    expect((await send(conversationId, id, 'Typed')).status).toBe(202);
    expect(await queued(conversationId)).toEqual(['Typed']);

    await finish(runId);
    await drainQueue(t.db, conversationId, target);
    const again = await send(conversationId, id, 'Typed');
    expect(again.status).toBe(201);
    expect(again.body.message.id).toBe(id);
    expect(await turns(conversationId)).toHaveLength(2);
  });

  it('is refused when its text changed, and keeps the first text', async () => {
    const { conversationId } = await startChat(t, 'First');
    const id = randomUUID();
    await send(conversationId, id, 'Typed');
    expect((await send(conversationId, id, 'Something else')).status).toBe(409);
    expect(await queued(conversationId)).toEqual(['Typed']);
  });
});

describe('a send while the turn does not simply run', () => {
  it('starts the next turn after a Stop that is still ending the turn', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'Before');
    await requestCancel(t.db, runId);
    expect((await send(conversationId, randomUUID(), 'After')).status).toBe(202);
    await finish(runId, 'cancelled');
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    expect((await turns(conversationId)).at(-1)?.content).toBe('After');
    expect(await queued(conversationId)).toEqual(['Before']);
  });

  it('brings an archived chat back and keeps the order of its queue', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'Queued');
    await finish(runId);
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [
      conversationId,
    ]);
    expect((await send(conversationId, randomUUID(), 'Typed')).status).toBe(202);
    expect((await turns(conversationId)).at(-1)?.content).toBe('Queued');
    expect(await queued(conversationId)).toEqual(['Typed']);
  });
});

describe('the worker', () => {
  it('claims the turns of one chat one after the other, however they were started', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    const next = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: 'Second' },
      await target(),
    );
    const other = await startChat(t, 'Another chat');

    expect((await claimNextJob(t.db, 30))?.runId).toBe(runId);
    await finish(runId, 'running');
    expect((await claimNextJob(t.db, 30))?.runId).toBe(other.runId);
    expect(await claimNextJob(t.db, 30)).toBeNull();
    await finish(runId);
    expect((await claimNextJob(t.db, 30))?.runId).toBe(next.run.id);
  });

  it('keeps a later turn behind one held for a usage limit', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    const next = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: 'Second' },
      await target(),
    );
    await t.db.query(`UPDATE runs SET usage_wait_until = now() + interval '1 hour' WHERE id = $1`, [
      runId,
    ]);
    await t.db.query(`UPDATE jobs SET available_at = now() + interval '1 hour' WHERE run_id = $1`, [
      runId,
    ]);
    expect(await claimNextJob(t.db, 30)).toBeNull();
    await finish(runId, 'cancelled');
    expect((await claimNextJob(t.db, 30))?.runId).toBe(next.run.id);
  });

  it('runs a workflow of its own lane beside the chat’s turn', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await claimNextJob(t.db, 30);
    await finish(runId, 'running');
    const lane = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: 'Beside' },
      await target(),
    );
    await t.db.query('UPDATE runs SET route = $2 WHERE id = $1', [
      lane.run.id,
      JSON.stringify({ [WORKFLOW_LANE]: true }),
    ]);
    expect((await claimNextJob(t.db, 30))?.runId).toBe(lane.run.id);
  });
});
