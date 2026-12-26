import { assistantSetup, assistantRun } from './ask-spark-support.ts';
import { startAssistantTopic } from '../src/companion/assistant-settings.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addToQueue, listQueue, type NewQueued } from '../src/persistence/chat-queue.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { requestCancel } from '../src/persistence/runs.ts';
import { drainQueue, sendNow, waitingQueues } from '../src/workflow/queue-drain.ts';
import { duringUnsavedStop } from './lock-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

async function finishedChat(title: string, status = 'succeeded') {
  const chat = await startChat(t, title);
  await t.db.query(`UPDATE runs SET status = $2 WHERE id = $1`, [chat.runId, status]);
  return chat;
}

async function queueOne(conversationId: string, content = 'Next') {
  const id = randomUUID();
  await addToQueue(t.db, conversationId, { id, content });
  return id;
}

async function archivedAt(conversationId: string): Promise<Date | null> {
  const { rows } = await t.db.query<{ archived_at: Date | null }>(
    'SELECT archived_at FROM conversations WHERE id = $1',
    [conversationId],
  );
  return rows[0]?.archived_at ?? null;
}

describe('the sweep for queues waiting to send', () => {
  it('skips chats whose last turn stopped, so they never crowd out one that can go on', async () => {
    const stopped: string[] = [];
    for (let index = 0; index < 21; index += 1) {
      const { conversationId } = await finishedChat(`Stopped ${index}`, 'cancelled');
      await queueOne(conversationId);
      stopped.push(conversationId);
    }
    const { conversationId: flowing } = await finishedChat('Flowing');
    await queueOne(flowing);

    const waiting = await waitingQueues(t.db);
    expect(waiting).toContain(flowing);
    expect(waiting.some((id) => stopped.includes(id))).toBe(false);
  });

  it('still sends a message waiting to interrupt a turn that stopped for it', async () => {
    const { conversationId, runId } = await finishedChat('Interrupted', 'cancelled');
    await queueOne(conversationId);
    await t.db.query(
      `INSERT INTO member_messages (id, conversation_id, run_id, body, urgency, status)
       VALUES ($1, $2, $3, 'Change course', 'now', 'interrupting')`,
      [randomUUID(), conversationId, runId],
    );
    expect(await waitingQueues(t.db)).toEqual([conversationId]);
  });

  it('takes the oldest waiting queue first', async () => {
    const { conversationId: older } = await finishedChat('Older');
    await queueOne(older);
    const { conversationId: newer } = await finishedChat('Newer');
    await queueOne(newer);
    expect(await waitingQueues(t.db, 1)).toEqual([older]);
  });
});

describe('a queue whose last turn the user stopped', () => {
  async function stoppedChat() {
    const chat = await finishedChat('Stopped', 'cancelled');
    const before = await queueOne(chat.conversationId, 'Before');
    await t.db.query('UPDATE runs SET cancel_requested_at = clock_timestamp() WHERE id = $1', [
      chat.runId,
    ]);
    return { ...chat, before };
  }

  it('stays paused for what was queued before the stop', async () => {
    const { conversationId } = await stoppedChat();
    expect(await waitingQueues(t.db)).toEqual([]);
    expect(await drainQueue(t.db, conversationId, target)).toBe('paused');
  });

  it('sends what the user wrote after the stop, and keeps the rest', async () => {
    const { conversationId, before } = await stoppedChat();
    await queueOne(conversationId, 'After');
    expect(await waitingQueues(t.db)).toEqual([conversationId]);
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    expect((await listQueue(t.db, conversationId)).map((item) => item.id)).toEqual([before]);
    expect((await getConversationDetail(t.db, conversationId))?.messages.at(-1)?.content).toBe(
      'After',
    );
  });

  it('starts the next turn with a message sent now while the turn is still stopping', async () => {
    const { conversationId, runId } = await startChat(t, 'Stopping');
    const first = await queueOne(conversationId, 'Left');
    const chosen = await queueOne(conversationId, 'Chosen');
    await requestCancel(t.db, runId);
    expect(await sendNow(t.db, conversationId, { id: chosen }, target)).toBe('queued');
    const typed = { id: randomUUID(), content: 'Typed' };
    expect(await sendNow(t.db, conversationId, typed, target)).toBe('queued');
    expect(await getMemberMessage(t.db, typed.id)).toBeNull();

    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE id = $1`, [runId]);
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    const detail = await getConversationDetail(t.db, conversationId);
    expect(detail?.messages.at(-1)?.content).toBe('Chosen');
    const left = async () => (await listQueue(t.db, conversationId)).map((item) => item.id);
    expect(await left()).toEqual([first, typed.id]);

    await t.db.query(
      `UPDATE runs SET status = 'cancelled', cancel_requested_at = clock_timestamp()
       WHERE conversation_id = $1 AND id <> $2`,
      [conversationId, runId],
    );
    expect(await waitingQueues(t.db)).toEqual([]);
    expect(await drainQueue(t.db, conversationId, target)).toBe('paused');
    expect(await left()).toEqual([first, typed.id]);
  });

  it('sees a Stop that is still being saved', async () => {
    const { conversationId, runId } = await startChat(t, 'Stopping');
    const id = await queueOne(conversationId, 'Chosen');
    await duringUnsavedStop(t, runId, async (stopSaved) => {
      const sent = sendNow(t.db, conversationId, { id }, target);
      await stopSaved();
      expect(await sent).toBe('queued');
    });
    expect(await getMemberMessage(t.db, id)).toBeNull();
  });

  it('does not count a message that came back to the queue when the turn stopped', async () => {
    const { conversationId } = await stoppedChat();
    await addToQueue(
      t.db,
      conversationId,
      { id: randomUUID(), content: 'Came back', createdAt: '2026-01-01T00:00:00.000Z' },
      'front',
    );
    expect(await drainQueue(t.db, conversationId, target)).toBe('paused');
  });

  it('does not count a message nobody typed', async () => {
    const { conversationId } = await stoppedChat();
    await addToQueue(t.db, conversationId, {
      id: randomUUID(),
      content: 'Said',
      origin: 'voice',
    });
    expect(await drainQueue(t.db, conversationId, target)).toBe('paused');
  });
});

describe('an archived chat with queued messages', () => {
  it('holds its queue instead of bringing the chat back', async () => {
    const { conversationId } = await finishedChat('Archived');
    const id = await queueOne(conversationId);
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [
      conversationId,
    ]);

    expect(await waitingQueues(t.db)).not.toContain(conversationId);
    expect(await drainQueue(t.db, conversationId, target)).toBe('archived');
    expect((await listQueue(t.db, conversationId)).map((item) => item.id)).toEqual([id]);
    expect(await archivedAt(conversationId)).not.toBeNull();

    await t.db.query('UPDATE conversations SET archived_at = NULL WHERE id = $1', [conversationId]);
    expect(await waitingQueues(t.db)).toContain(conversationId);
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
  });
});

describe('the turn a queued message starts', () => {
  async function turnStartedBy(conversationId: string, id: string) {
    const detail = await getConversationDetail(t.db, conversationId);
    return detail?.runs.find((run) => run.userMessageId === id);
  }

  async function drained(item: Partial<NewQueued> = {}) {
    const { conversationId } = await finishedChat('Add CSV export');
    const id = randomUUID();
    await addToQueue(t.db, conversationId, { id, content: 'Use tabs instead', ...item });
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    return turnStartedBy(conversationId, id);
  }

  it('is marked as a plan change when the user typed it during the turn before', async () => {
    expect(await drained()).toMatchObject({ queuedPlanChange: true });
  });

  it('is not a plan change for a slash command, a typed command or a message nobody typed', async () => {
    const review = 'Review the changes in this chat and give me a second opinion.';
    for (const item of [
      { content: review, fromCommand: true },
      { content: '/compact' },
      { origin: 'voice' },
      { origin: 'workflow' },
    ] as const) {
      const run = await drained(item);
      expect(run).toBeDefined();
      expect(run).not.toHaveProperty('queuedPlanChange');
    }
  });

  it('is not a plan change when the message was queued before the turn before started', async () => {
    const { conversationId, runId } = await finishedChat('Add CSV export');
    const id = await queueOne(conversationId, 'Use tabs instead');
    await t.db.query(
      `UPDATE chat_queue SET created_at = (SELECT created_at FROM runs WHERE id = $2)
         - interval '1 second' WHERE id = $1`,
      [id, runId],
    );
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    expect(await turnStartedBy(conversationId, id)).not.toHaveProperty('queuedPlanChange');
  });

  it('is not a plan change when an older message is sent now while the turn before stops', async () => {
    const { conversationId, runId } = await startChat(t, 'Add CSV export');
    const id = await queueOne(conversationId, 'Use tabs instead');
    await t.db.query(
      `UPDATE chat_queue SET created_at = (SELECT created_at FROM runs WHERE id = $2)
         - interval '1 second' WHERE id = $1`,
      [id, runId],
    );
    await requestCancel(t.db, runId);
    expect(await sendNow(t.db, conversationId, { id }, target)).toBe('queued');
    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE id = $1`, [runId]);
    expect(await waitingQueues(t.db)).toEqual([conversationId]);
    expect(await drainQueue(t.db, conversationId, target)).toBe('sent');
    expect(await turnStartedBy(conversationId, id)).not.toHaveProperty('queuedPlanChange');
  });

  it('keeps the mark when the user sends the queued message now, and gives none to a new one', async () => {
    const { conversationId } = await finishedChat('Add CSV export');
    const queued = await queueOne(conversationId, 'Use tabs instead');
    expect(await sendNow(t.db, conversationId, { id: queued }, target)).toBe('sent');
    expect(await turnStartedBy(conversationId, queued)).toMatchObject({ queuedPlanChange: true });

    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE conversation_id = $1`, [
      conversationId,
    ]);
    const fresh = randomUUID();
    const request = { id: fresh, content: 'Add a header row' };
    expect(await sendNow(t.db, conversationId, request, target)).toBe('sent');
    expect(await turnStartedBy(conversationId, fresh)).not.toHaveProperty('queuedPlanChange');
  });
});

it('resumes only fresh Ask Spark voice input after a deliberate topic reset', async () => {
  const assistant = await assistantSetup(t);
  const interrupted = await assistantRun(t, assistant, 'old question', 'voice');
  await t.db.query("UPDATE runs SET status='outcome_unknown' WHERE id=$1", [interrupted]);
  const old = { id: randomUUID(), origin: 'voice' as const, content: 'before reset' };
  await addToQueue(t.db, assistant, old);
  expect(await drainQueue(t.db, assistant, target)).toBe('paused');
  await t.db.query('DELETE FROM chat_queue WHERE id=$1', [old.id]);
  await startAssistantTopic(t.db, t.workspaceId);
  await addToQueue(t.db, assistant, { ...old, id: randomUUID(), content: 'new question' });
  expect(await waitingQueues(t.db)).toContain(assistant);
  expect(await drainQueue(t.db, assistant, target)).toBe('sent');
  await t.db.query("UPDATE runs SET status='failed' WHERE conversation_id=$1 AND id<>$2", [
    assistant,
    interrupted,
  ]);
  await addToQueue(t.db, assistant, { ...old, id: randomUUID(), content: 'after failure' });
  expect(await drainQueue(t.db, assistant, target)).toBe('paused');
});
