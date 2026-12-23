import { chatTurn } from './chat-turns.ts';
import type { Queryable } from './db.ts';

const BEFORE_LAST_STOP = `EXISTS (
  SELECT 1 FROM runs stopped
  WHERE stopped.id = (
      SELECT latest.id FROM runs latest
      WHERE latest.conversation_id = q.conversation_id AND ${chatTurn('latest')}
      ORDER BY latest.created_at DESC LIMIT 1
    )
    AND q.created_at < stopped.cancel_requested_at
    AND q.after_stop_of IS DISTINCT FROM stopped.id
    AND NOT EXISTS (
      SELECT 1 FROM member_messages m WHERE m.run_id = stopped.id AND m.status = 'interrupting'
    ))`;

export const PAUSED_BY_STOP = `(q.origin IS DISTINCT FROM 'chat'
  AND (q.paused_by_stop OR ${BEFORE_LAST_STOP}))`;

export async function keepPausedByStop(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `UPDATE chat_queue q SET paused_by_stop = true
     WHERE q.conversation_id = $1 AND NOT q.paused_by_stop AND ${PAUSED_BY_STOP}`,
    [conversationId],
  );
}

export async function resumeQueued(db: Queryable, id: string): Promise<void> {
  await db.query('UPDATE chat_queue SET paused_by_stop = false WHERE id = $1', [id]);
}
