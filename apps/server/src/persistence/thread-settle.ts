import type { ThreadStatus } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { OWED_TO_PARENT } from './thread-plans.ts';
import { notifyThreadsChanged, threadRow } from './threads.ts';

export const SETTLED_BEFORE_REPLY = 'The thread was settled.';

export interface SettleRequest {
  threadId: string;
  by: 'user' | 'agent';
  reason: string | null;
  approvalId: string | null;
  only?: { parentId: string; statuses: readonly ThreadStatus[] };
}

export type SettleOutcome =
  | { kind: 'settled'; parentId: string | null; stopRunIds: string[] }
  | { kind: 'already'; parentId: string | null }
  | { kind: 'refused'; status: ThreadStatus }
  | { kind: 'missing' };

interface LinkRow {
  parent_conversation_id: string | null;
  settled: boolean;
}

const ACTIVE = `('queued', 'running', 'awaiting_approval')`;

async function link(client: Queryable, threadId: string): Promise<LinkRow | null> {
  const { rows } = await client.query<LinkRow>(
    `SELECT parent_conversation_id, settled_at IS NOT NULL AS settled
     FROM threads WHERE conversation_id = $1`,
    [threadId],
  );
  return rows[0] ?? null;
}

async function owesReport(client: Queryable, threadId: string): Promise<boolean> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM threads s JOIN chat_asks a ON a.to_conversation_id = s.conversation_id
     WHERE s.conversation_id = $1 AND ${OWED_TO_PARENT} AND a.state = 'waiting' LIMIT 1`,
    [threadId],
  );
  return rowCount === 1;
}

async function statusNow(client: Queryable, threadId: string): Promise<ThreadStatus | null> {
  if (await owesReport(client, threadId)) {
    const status = (await threadRow(client, threadId))?.status ?? null;
    return status === 'ready_for_review' || status === 'done' ? 'working' : status;
  }
  return (await threadRow(client, threadId))?.status ?? null;
}

async function endParentAsks(client: Queryable, threadId: string): Promise<void> {
  await client.query(
    `UPDATE chat_asks a SET state = CASE WHEN a.state = 'waiting' THEN 'no_reply' ELSE a.state END,
       no_reply_reason = $2, settled_at = now()
     FROM threads s
     WHERE s.conversation_id = $1 AND a.to_conversation_id = s.conversation_id
       AND ${OWED_TO_PARENT}
       AND a.settled_at IS NULL AND (a.state = 'waiting' OR a.delivered_as IS NULL)`,
    [threadId, SETTLED_BEFORE_REPLY],
  );
  await client.query(
    `DELETE FROM chat_queue q USING chat_asks a
     WHERE q.conversation_id = $1 AND a.id = q.id AND a.delivered_as IS NULL`,
    [threadId],
  );
}

async function activeTurns(client: Queryable, threadId: string): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
       AND status IN ${ACTIVE} ORDER BY created_at, id`,
    [threadId],
  );
  return rows.map((row) => row.id);
}

async function settleLocked(client: Queryable, request: SettleRequest): Promise<SettleOutcome> {
  const { threadId, only } = request;
  await client.query('SELECT id FROM conversations WHERE id = $1 FOR NO KEY UPDATE', [threadId]);
  const found = await link(client, threadId);
  if (!found) return { kind: 'missing' };
  const parentId = found.parent_conversation_id;
  if (only && parentId !== only.parentId) return { kind: 'missing' };
  if (found.settled) return { kind: 'already', parentId };
  if (only) {
    const status = await statusNow(client, threadId);
    if (status === null) return { kind: 'missing' };
    if (!only.statuses.includes(status)) return { kind: 'refused', status };
  }
  await endParentAsks(client, threadId);
  await client.query(
    `UPDATE threads SET settled_at = now(), settled_by = $2, settle_reason = $3,
       settle_approval_id = $4, wrapped_up_at = COALESCE(wrapped_up_at, now())
     WHERE conversation_id = $1`,
    [threadId, request.by, request.reason, request.approvalId],
  );
  const stopRunIds = await activeTurns(client, threadId);
  await notifyThreadsChanged(client, threadId);
  if (parentId) await notifyThreadsChanged(client, parentId);
  return { kind: 'settled', parentId, stopRunIds };
}

export function settleThread(db: Db, request: SettleRequest): Promise<SettleOutcome> {
  return withTransaction(db, (client) => settleLocked(client, request));
}

export async function reopenThread(db: Queryable, threadId: string): Promise<boolean> {
  const { rows } = await db.query<{ parent_conversation_id: string | null }>(
    `UPDATE threads SET settled_at = NULL, settled_by = NULL, settle_reason = NULL,
       settle_approval_id = NULL,
       wrapped_up_at = CASE WHEN wrapped_up_at = settled_at AND EXISTS (
         SELECT 1 FROM threads other
         WHERE other.parent_conversation_id = threads.parent_conversation_id
           AND other.conversation_id <> threads.conversation_id
           AND other.settled_at IS NULL AND other.wrapped_up_at IS NULL
       ) THEN NULL ELSE wrapped_up_at END
     WHERE conversation_id = $1 AND settled_at IS NOT NULL
     RETURNING parent_conversation_id`,
    [threadId],
  );
  const row = rows[0];
  if (!row) return false;
  await notifyThreadsChanged(db, threadId);
  if (row.parent_conversation_id) await notifyThreadsChanged(db, row.parent_conversation_id);
  return true;
}

export async function isSettledThread(db: Queryable, conversationId: string): Promise<boolean> {
  return (await link(db, conversationId))?.settled ?? false;
}

export async function settledThreadTurns(db: Queryable): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT r.id FROM threads s JOIN runs r ON r.conversation_id = s.conversation_id
     WHERE s.settled_at IS NOT NULL AND r.parent_run_id IS NULL
       AND r.status IN ${ACTIVE} AND r.cancel_requested_at IS NULL
     ORDER BY r.created_at, r.id`,
  );
  return rows.map((row) => row.id);
}
