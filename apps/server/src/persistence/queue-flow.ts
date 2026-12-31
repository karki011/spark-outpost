import { chatTurn } from './chat-turns.ts';
import type { Queryable } from './db.ts';
import { OWN_THREAD_REPORT_OR_REPLY, TYPED_BY_USER } from './queue-handoff.ts';
import { PAUSED_BY_STOP } from './queue-pause.ts';

export const ACTIVE_STATUSES = `('queued', 'running', 'awaiting_approval')`;

export async function activeTurn(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
       AND status IN ${ACTIVE_STATUSES}
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

interface LastTurn {
  status: string;
  created_at: Date;
}

export async function lastTurn(db: Queryable, conversationId: string): Promise<LastTurn | null> {
  const { rows } = await db.query<LastTurn>(
    `SELECT status, created_at FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

export async function queueHolds(db: Queryable, conversationId: string): Promise<boolean> {
  const turn = await lastTurn(db, conversationId);
  if (turn && turn.status !== 'succeeded') return true;
  const { rowCount } = await db.query(
    `SELECT 1 FROM chat_queue q WHERE q.conversation_id = $1 AND ${PAUSED_BY_STOP} LIMIT 1`,
    [conversationId],
  );
  return rowCount === 1;
}

const LAST_TURN_FLOWS = `COALESCE((
  SELECT r.status FROM runs r WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
  ORDER BY r.created_at DESC LIMIT 1
), 'succeeded') = 'succeeded'`;

const TYPED_AFTER_STOP = `${TYPED_BY_USER} AND (
  SELECT q.after_stop_of IS NOT DISTINCT FROM r.id OR q.created_at >= r.cancel_requested_at
  FROM runs r
  WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
  ORDER BY r.created_at DESC LIMIT 1)`;

const THREAD_WORD_AFTER_STOP = `EXISTS (
  SELECT 1 FROM chat_asks a
  WHERE a.id = q.id AND ${OWN_THREAD_REPORT_OR_REPLY}
    AND a.created_at >= (
      SELECT r.cancel_requested_at FROM runs r
      WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
      ORDER BY r.created_at DESC LIMIT 1))`;

const NEW_VOICE_TOPIC = `q.origin = 'voice' AND EXISTS (
  SELECT 1 FROM profiles p WHERE p.assistant_conversation_id = q.conversation_id
    AND q.created_at > p.assistant_history_from
    AND NOT EXISTS (
      SELECT 1 FROM runs r WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
        AND r.created_at >= p.assistant_history_from
    )
)`;

export const GOES_NEXT = `(NOT ${PAUSED_BY_STOP}
  AND ((${LAST_TURN_FLOWS}) OR (${TYPED_AFTER_STOP}) OR (${THREAD_WORD_AFTER_STOP})
    OR (${NEW_VOICE_TOPIC})))`;

export async function nextInQueue(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT q.id FROM chat_queue q WHERE q.conversation_id = $1 AND ${GOES_NEXT}
     ORDER BY q.position, q.created_at, q.id LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

export interface LockedChat {
  archived: boolean;
  terminal: boolean;
}

export async function lockChat(db: Queryable, conversationId: string): Promise<LockedChat | null> {
  const { rows } = await db.query<LockedChat>(
    `SELECT archived_at IS NOT NULL AS archived, session_type = 'terminal' AS terminal
     FROM conversations WHERE id = $1 FOR UPDATE`,
    [conversationId],
  );
  return rows[0] ?? null;
}

export async function stoppedByUser(db: Queryable, runId: string): Promise<boolean> {
  const { rows } = await db.query<{ stopping: boolean }>(
    `SELECT cancel_requested_at IS NOT NULL AS stopping FROM runs WHERE id = $1 FOR KEY SHARE`,
    [runId],
  );
  if (!rows[0]?.stopping) return false;
  const interrupting = await db.query(
    `SELECT 1 FROM member_messages WHERE run_id = $1 AND status = 'interrupting' LIMIT 1`,
    [runId],
  );
  return interrupting.rowCount === 0;
}

export async function sendAfterStop(db: Queryable, id: string, stopped: string): Promise<void> {
  await db.query('UPDATE chat_queue SET after_stop_of = $2 WHERE id = $1', [id, stopped]);
}
