import { statedResultSchema, type StatedResult } from '../threads/stated-result.ts';
import type { Queryable } from './db.ts';

const OPEN_TASK = `a.kind = 'task' AND a.state = 'waiting'
  AND EXISTS (SELECT 1 FROM threads s WHERE s.task_ask_id = a.id AND s.conversation_id = a.to_conversation_id)`;

export async function taskAskOfTurn(
  db: Queryable,
  conversationId: string,
  runId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT a.id FROM chat_asks a
     JOIN runs r ON r.id = $2 AND r.conversation_id = $1
     WHERE a.to_conversation_id = $1 AND a.run_id = COALESCE(r.parent_run_id, r.id)
       AND ${OPEN_TASK}`,
    [conversationId, runId],
  );
  return rows[0]?.id ?? null;
}

export async function saveStatedResult(
  db: Queryable,
  askId: string,
  result: StatedResult,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE chat_asks a SET stated_result = $2 WHERE a.id = $1 AND ${OPEN_TASK}`,
    [askId, JSON.stringify(result)],
  );
  return rowCount === 1;
}

export interface TaskAskProgress {
  stated: StatedResult | null;
  nudges: number;
}

export async function taskAskProgress(db: Queryable, askId: string): Promise<TaskAskProgress> {
  const { rows } = await db.query<{ stated_result: unknown; result_nudges: number }>(
    'SELECT stated_result, result_nudges FROM chat_asks WHERE id = $1',
    [askId],
  );
  const row = rows[0];
  return {
    stated: statedResultSchema.safeParse(row?.stated_result).data ?? null,
    nudges: row?.result_nudges ?? 0,
  };
}

export async function lockChat(db: Queryable, conversationId: string): Promise<void> {
  await db.query('SELECT id FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
}

export async function taskAskUnchanged(
  db: Queryable,
  askId: string,
  read: { runId: string; nudges: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM chat_asks
     WHERE id = $1 AND run_id = $2 AND result_nudges = $3 AND state = 'waiting'`,
    [askId, read.runId, read.nudges],
  );
  return rowCount === 1;
}

export async function countNudge(
  db: Queryable,
  askId: string,
  read: { runId: string; nudges: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE chat_asks SET result_nudges = result_nudges + 1
     WHERE id = $1 AND run_id = $2 AND result_nudges = $3 AND state = 'waiting'`,
    [askId, read.runId, read.nudges],
  );
  return rowCount === 1;
}

export async function markSparkNote(db: Queryable, runId: string): Promise<void> {
  await db.query('UPDATE runs SET spark_note = true WHERE id = $1', [runId]);
}

export async function moveTaskToTurn(db: Queryable, askId: string, runId: string): Promise<void> {
  await db.query('UPDATE chat_asks SET run_id = $2 WHERE id = $1', [askId, runId]);
}

export async function taskTurnReplies(db: Queryable, askId: string): Promise<string[]> {
  const { rows } = await db.query<{ reply: string }>(
    `SELECT COALESCE(said.final_reply, said.content, '') AS reply
     FROM chat_asks a
     JOIN runs first ON first.user_message_id = a.id AND first.parent_run_id IS NULL
     JOIN runs last ON last.id = a.run_id
     JOIN runs r ON r.conversation_id = a.to_conversation_id AND r.parent_run_id IS NULL
       AND r.created_at BETWEEN first.created_at AND last.created_at
     LEFT JOIN LATERAL (
       SELECT m.content, m.final_reply FROM messages m
       WHERE m.run_id = r.id AND m.role = 'assistant'
       ORDER BY m.created_at, m.id LIMIT 1
     ) said ON true
     WHERE a.id = $1
     ORDER BY r.created_at, r.id`,
    [askId],
  );
  return rows.map((row) => row.reply).filter((reply) => reply.trim() !== '');
}

export async function clearStatedResult(db: Queryable, askId: string): Promise<void> {
  await db.query('UPDATE chat_asks SET stated_result = NULL WHERE id = $1', [askId]);
}
