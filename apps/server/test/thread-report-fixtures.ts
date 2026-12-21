import type { ChatAsk, ThreadReport } from '@spark-outpost/contracts';
import { listChatAsks } from '../src/persistence/chat-asks.ts';
import { getThread } from '../src/persistence/threads.ts';
import { RESULT_NUDGES_MAX } from '../src/threads/result-nudge.ts';
import { startHeldThread } from '../src/threads/start.ts';
import { fakeTarget, finishTurn } from './chat-ask-fixtures.ts';
import type { TestDb } from './support.ts';

export const REPORT_REPLY = [
  'The endpoint is in.',
  'Changed: GET /orders returns total_cents.',
  'Risks: The old total field is gone.',
  'Blockers: None',
].join('\n');

export interface StartedTask {
  id: string;
  askId: string;
  runId: string;
}

export async function taskOf(t: TestDb, threadChatId: string): Promise<StartedTask> {
  const { rows } = await t.db.query<{ task_ask_id: string; run_id: string }>(
    `SELECT s.task_ask_id, a.run_id FROM threads s JOIN chat_asks a ON a.id = s.task_ask_id
     WHERE s.conversation_id = $1`,
    [threadChatId],
  );
  const row = rows[0];
  if (!row) throw new Error(`Thread ${threadChatId} has no task turn.`);
  return { id: threadChatId, askId: row.task_ask_id, runId: row.run_id };
}

export async function startTask(t: TestDb, threadChatId: string): Promise<StartedTask> {
  const deps = { db: t.db, workspaceId: t.workspaceId, resolveTarget: fakeTarget };
  await startHeldThread(deps, threadChatId, 'the test started it');
  return taskOf(t, threadChatId);
}

export async function endTask(
  t: TestDb,
  task: StartedTask,
  status: 'succeeded' | 'failed' | 'cancelled' = 'succeeded',
  reply: string = REPORT_REPLY,
): Promise<void> {
  await t.db.query('UPDATE chat_asks SET result_nudges = $2 WHERE id = $1', [
    task.askId,
    RESULT_NUDGES_MAX,
  ]);
  await finishTurn(t, task.runId, status, reply);
}

export async function asksOf(
  t: TestDb,
  conversationId: string,
  kind: ChatAsk['kind'],
): Promise<ChatAsk[]> {
  const asks = await listChatAsks(t.db, conversationId);
  return asks.filter((ask) => ask.kind === kind && ask.to.id === conversationId);
}

export async function reportOn(t: TestDb, threadChatId: string): Promise<ThreadReport | null> {
  return (await getThread(t.db, threadChatId))?.report ?? null;
}

export async function reportedAt(t: TestDb, threadChatId: string): Promise<Date | null> {
  return (await getThread(t.db, threadChatId))?.reportedAt ?? null;
}
