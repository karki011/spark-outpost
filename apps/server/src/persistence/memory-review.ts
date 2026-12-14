import { MEMORY_REVIEW_BATCHES_PER_DAY } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

export interface ReviewSetting {
  enabled: boolean;
  since: Date | null;
}

export async function memoryReviewSetting(
  db: Queryable,
  workspaceId: string,
): Promise<ReviewSetting> {
  const { rows } = await db.query<{ enabled: boolean; since: Date | null }>(
    `SELECT memory_history AND memory_suggestions AS enabled, memory_suggestions_since AS since
     FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  const row = rows[0];
  return row?.enabled && row.since ? { enabled: true, since: row.since } : NO_REVIEW;
}

const NO_REVIEW: ReviewSetting = { enabled: false, since: null };

export async function setMemoryReviewEnabled(
  db: Queryable,
  workspaceId: string,
  enabled: boolean,
  now: Date,
  today: string | null = null,
): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE profiles SET memory_suggestions = $2, memory_learning = memory_learning AND $2,
       memory_suggestions_since = CASE WHEN $2 THEN $3::timestamptz END
     WHERE workspace_id = $1 AND memory_suggestions IS DISTINCT FROM $2`,
    [workspaceId, enabled, now],
  );
  if (rowCount !== 1) return;
  await db.query(
    `INSERT INTO memory_review_state (workspace_id, epoch) VALUES ($1, 1)
     ON CONFLICT (workspace_id) DO UPDATE SET epoch = memory_review_state.epoch + 1,
       habits_through = NULL`,
    [workspaceId],
  );
  if (!enabled || !today) return;
  await db.query(
    `UPDATE memory_reviews r SET finished_at = NULL
     FROM memory_review_state s
     WHERE r.workspace_id = $1 AND s.workspace_id = r.workspace_id AND r.day = $2::date
       AND s.day = r.day AND s.batches < $3`,
    [workspaceId, today, MEMORY_REVIEW_BATCHES_PER_DAY],
  );
}

export interface ReviewState {
  epoch: number;
  day: string | null;
  batches: number;
  habitsThrough: Date | null;
}

export async function reviewState(db: Queryable, workspaceId: string): Promise<ReviewState> {
  const { rows } = await db.query<{
    epoch: number;
    day: string | null;
    batches: number;
    habits_through: Date | null;
  }>(
    `SELECT epoch, day::text AS day, batches, habits_through FROM memory_review_state
     WHERE workspace_id = $1`,
    [workspaceId],
  );
  const row = rows[0];
  return {
    epoch: row?.epoch ?? 0,
    day: row?.day ?? null,
    batches: row?.batches ?? 0,
    habitsThrough: row?.habits_through ?? null,
  };
}

export async function claimReviewDay(
  db: Queryable,
  workspaceId: string,
  day: string,
  now: Date,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `WITH claimed AS (
       UPDATE memory_review_state SET day = $2::date, batches = 0
       WHERE workspace_id = $1 AND (day IS NULL OR day < $2::date)
       RETURNING workspace_id
     )
     INSERT INTO memory_reviews (id, workspace_id, day, started_at)
     SELECT $3, claimed.workspace_id, $2::date, $4 FROM claimed
     ON CONFLICT (workspace_id, day) DO UPDATE SET started_at = memory_reviews.started_at
     RETURNING id`,
    [workspaceId, day, newId(), now],
  );
  return rowCount === 1;
}

export interface ReviewRow {
  id: string;
  day: string;
  finishedAt: Date | null;
  chatsRead: number;
  proposed: number;
  applied: number;
}

export async function reviewOfDay(
  db: Queryable,
  workspaceId: string,
  day: string,
): Promise<ReviewRow | null> {
  const { rows } = await db.query<{
    id: string;
    day: string;
    finished_at: Date | null;
    chats_read: number;
    proposed: number;
    applied: number;
  }>(
    `SELECT id, day::text AS day, finished_at, chats_read, proposed, applied FROM memory_reviews
     WHERE workspace_id = $1 AND day = $2::date`,
    [workspaceId, day],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    day: row.day,
    finishedAt: row.finished_at,
    chatsRead: row.chats_read,
    proposed: row.proposed,
    applied: row.applied,
  };
}

export async function spendReviewBatch(
  db: Queryable,
  workspaceId: string,
  review: { day: string; epoch: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE memory_review_state SET batches = batches + 1
     WHERE workspace_id = $1 AND day = $2::date AND epoch = $3 AND batches < $4`,
    [workspaceId, review.day, review.epoch, MEMORY_REVIEW_BATCHES_PER_DAY],
  );
  return rowCount === 1;
}

const CURRENT_DAY = `r.workspace_id = $1 AND r.day = $2::date AND EXISTS (
  SELECT 1 FROM memory_review_state s WHERE s.workspace_id = r.workspace_id AND s.epoch = $3)`;

export async function finishReviewDay(
  db: Queryable,
  workspaceId: string,
  review: { day: string; epoch: number },
  now: Date,
): Promise<void> {
  await db.query(
    `UPDATE memory_reviews r SET finished_at = $4 WHERE ${CURRENT_DAY} AND r.finished_at IS NULL`,
    [workspaceId, review.day, review.epoch, now],
  );
}

export async function reopenReviewDay(
  db: Queryable,
  workspaceId: string,
  day: string,
): Promise<void> {
  await db.query(
    `UPDATE memory_reviews SET finished_at = NULL WHERE workspace_id = $1 AND day = $2::date`,
    [workspaceId, day],
  );
}

export async function countChatsRead(
  db: Queryable,
  workspaceId: string,
  review: { day: string; epoch: number },
  chats: number,
): Promise<void> {
  await db.query(
    `UPDATE memory_reviews r SET chats_read = r.chats_read + $4 WHERE ${CURRENT_DAY}`,
    [workspaceId, review.day, review.epoch, chats],
  );
}

export async function lastReviewedAt(db: Queryable, workspaceId: string): Promise<Date | null> {
  const { rows } = await db.query<{ at: Date | null }>(
    'SELECT max(finished_at) AS at FROM memory_reviews WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.at ?? null;
}

export async function workspaceBusy(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE c.workspace_id = $1 AND c.kind <> 'digest' AND r.status IN ('queued', 'running')
     LIMIT 1`,
    [workspaceId],
  );
  return rows.length > 0;
}

export async function lockMemoryReview(db: Queryable, workspaceId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`memory-review:${workspaceId}`]);
}
