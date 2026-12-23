import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { freeForNudge } from '../src/threads/result-nudge.ts';
import { CHAT_TASK_QUEUED } from '../src/persistence/thread-facts.ts';
import { startAgentCycleRun } from '../src/persistence/agent-cycle-runs.ts';
import {
  addToQueue,
  editQueued,
  listQueue,
  reorderQueue,
  type NewQueued,
} from '../src/persistence/chat-queue.ts';
import { requestCancel } from '../src/persistence/runs.ts';
import { drainQueue, sendNow, waitingQueues } from '../src/workflow/queue-drain.ts';
import { sendWhenFree } from '../src/workflow/send-turn.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

async function queueOne(conversationId: string, content: string, item: Partial<NewQueued> = {}) {
  const id = randomUUID();
  await addToQueue(t.db, conversationId, { id, content, ...item });
  return id;
}

const finish = (runId: string, status = 'succeeded') =>
  t.db.query('UPDATE runs SET status = $2 WHERE id = $1', [runId, status]);

const type = (conversationId: string, content: string) =>
  sendWhenFree(
    t.db,
    conversationId,
    { id: randomUUID(), content },
    { provider: 'fake' },
    t.workspaceId,
  );

async function latestRun(conversationId: string): Promise<string> {
  const { rows } = await t.db.query<{ id: string }>(
    'SELECT id FROM runs WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1',
    [conversationId],
  );
  return rows[0]!.id;
}

async function sentTexts(conversationId: string): Promise<string[]> {
  const { rows } = await t.db.query<{ content: string }>(
    `SELECT content FROM messages WHERE conversation_id = $1 AND role = 'user' ORDER BY created_at`,
    [conversationId],
  );
  return rows.map((row) => row.content);
}

const paused = async (conversationId: string) =>
  (await listQueue(t.db, conversationId)).filter((item) => item.paused).map((item) => item.content);

const drain = (conversationId: string) => drainQueue(t.db, conversationId, target);

async function stoppedWith(contents: string[], status = 'cancelled') {
  const { conversationId, runId } = await startChat(t, 'First');
  const ids: string[] = [];
  for (const content of contents) ids.push(await queueOne(conversationId, content));
  await requestCancel(t.db, runId);
  await finish(runId, status);
  return { conversationId, runId, ids };
}

describe('a message queued before a Stop', () => {
  it('is not work that still waits, right after the Stop', async () => {
    const { conversationId } = await stoppedWith(['Before']);
    const { rows } = await t.db.query<{ queued: boolean }>(
      `SELECT ${CHAT_TASK_QUEUED} AS queued FROM conversations c WHERE c.id = $1`,
      [conversationId],
    );
    expect(rows).toEqual([{ queued: false }]);
    expect(await freeForNudge(t.db, conversationId)).toBe(true);
  });

  it('stays paused after a message typed later started and finished a turn', async () => {
    const { conversationId } = await stoppedWith(['Before']);
    expect(await paused(conversationId)).toEqual(['Before']);

    expect(await type(conversationId, 'After')).not.toBeNull();
    await finish(await latestRun(conversationId));

    expect(await drain(conversationId)).toBe('paused');
    expect(await waitingQueues(t.db)).toEqual([]);
    expect(await paused(conversationId)).toEqual(['Before']);
    expect(await sentTexts(conversationId)).toEqual(['First', 'After']);
  });

  it('stays paused when the later message was typed while the turn was stopping', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'Before');
    await requestCancel(t.db, runId);
    expect(await type(conversationId, 'While stopping')).toBeNull();
    expect(await paused(conversationId)).toEqual(['Before']);

    await finish(runId, 'cancelled');
    expect(await drain(conversationId)).toBe('sent');
    await finish(await latestRun(conversationId));
    expect(await drain(conversationId)).toBe('paused');
    expect(await sentTexts(conversationId)).toEqual(['First', 'While stopping']);
  });

  it('is paused too when the turn finished before the Stop took hold', async () => {
    const { conversationId } = await stoppedWith(['Before'], 'succeeded');
    expect(await drain(conversationId)).toBe('paused');
  });

  it('lets messages queued during a later turn go past it', async () => {
    const { conversationId } = await stoppedWith(['Before']);
    await type(conversationId, 'After');
    await queueOne(conversationId, 'Later');
    await finish(await latestRun(conversationId));

    expect(await drain(conversationId)).toBe('sent');
    expect(await sentTexts(conversationId)).toEqual(['First', 'After', 'Later']);
    expect(await paused(conversationId)).toEqual(['Before']);
  });

  it('stays paused through a second Stop, which pauses what was queued since', async () => {
    const { conversationId } = await stoppedWith(['Before']);
    await type(conversationId, 'After');
    await queueOne(conversationId, 'Second');
    const second = await latestRun(conversationId);
    await requestCancel(t.db, second);
    await finish(second, 'cancelled');
    await type(conversationId, 'Third');
    await finish(await latestRun(conversationId));

    expect(await drain(conversationId)).toBe('paused');
    expect(await paused(conversationId)).toEqual(['Before', 'Second']);
  });

  it('stays paused when it is edited or moved', async () => {
    const { conversationId, ids } = await stoppedWith(['One', 'Two']);
    await editQueued(t.db, conversationId, ids[0]!, 'One, edited');
    await reorderQueue(t.db, conversationId, [ids[1]!, ids[0]!]);
    await type(conversationId, 'After');
    await finish(await latestRun(conversationId));

    expect(await drain(conversationId)).toBe('paused');
    expect(await paused(conversationId)).toEqual(['Two', 'One, edited']);
  });

  it('stays paused after a turn the agent started by itself', async () => {
    const { conversationId } = await stoppedWith(['Before']);
    const cycle = await startAgentCycleRun(t.db, conversationId, { provider: 'fake' });
    expect(cycle).not.toBeNull();
    await finish(cycle!);
    expect(await drain(conversationId)).toBe('paused');
  });

  it('goes when the user sends it now, and leaves the others paused', async () => {
    const { conversationId, ids } = await stoppedWith(['One', 'Two']);
    expect(await sendNow(t.db, conversationId, { id: ids[1]! }, target)).toBe('sent');
    await finish(await latestRun(conversationId));
    expect(await drain(conversationId)).toBe('paused');
    expect(await sentTexts(conversationId)).toEqual(['First', 'Two']);
    expect(await paused(conversationId)).toEqual(['One']);
  });

  it('goes next when the user sends it now while the next turn is stopping', async () => {
    const { conversationId, ids } = await stoppedWith(['Before']);
    await type(conversationId, 'After');
    const second = await latestRun(conversationId);
    await requestCancel(t.db, second);
    expect(await sendNow(t.db, conversationId, { id: ids[0]! }, target)).toBe('queued');
    expect(await paused(conversationId)).toEqual([]);
    await finish(second, 'cancelled');
    expect(await drain(conversationId)).toBe('sent');
    expect(await sentTexts(conversationId)).toEqual(['First', 'After', 'Before']);
  });

  it('never holds back a message from another chat, which the user cannot send', async () => {
    const { conversationId, runId } = await startChat(t, 'First');
    await queueOne(conversationId, 'From a chat', { origin: 'chat' });
    await requestCancel(t.db, runId);
    await finish(runId, 'cancelled');
    expect(await drain(conversationId)).toBe('paused');
    await type(conversationId, 'After');
    await finish(await latestRun(conversationId));
    expect(await drain(conversationId)).toBe('sent');
  });
});
