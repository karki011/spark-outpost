import { MEMORY_REVIEW_DETAIL_DAYS, MEMORY_SUGGESTION_DAYS } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { suppressUntil, suppressionHash } from './suppress.ts';

const DAY_MS = 24 * 3_600_000;

export const SAVED_IN_SCOPE = `CASE WHEN s.teammate_id IS NULL
  THEN EXISTS (SELECT 1 FROM about_me_lines l
    WHERE l.workspace_id = s.workspace_id AND lower(regexp_replace(
        btrim(regexp_replace(l.text, '\\s+', ' ', 'g')), '[.!?]+$', '')) = s.body_key)
  ELSE EXISTS (SELECT 1 FROM teammate_memory_lines l
    WHERE l.teammate_id = s.teammate_id AND l.body_key = s.body_key)
END`;

export const HAS_EVIDENCE = `EXISTS (
  SELECT 1 FROM memory_suggestion_evidence e WHERE e.suggestion_id = s.id)`;

export const OPEN = `s.workspace_id = $1 AND s.origin = 'review' AND s.status = 'open'
  AND s.created_at > $2
  AND ${HAS_EVIDENCE} AND NOT ${SAVED_IN_SCOPE}`;

export function suggestionExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + MEMORY_SUGGESTION_DAYS * DAY_MS);
}

export function suggestionCutoff(now: Date): Date {
  return new Date(now.getTime() - MEMORY_SUGGESTION_DAYS * DAY_MS);
}

async function expire(db: Queryable, workspaceId: string, now: Date): Promise<void> {
  const { rows } = await db.query<{ teammate_id: string | null; body_key: string }>(
    `UPDATE memory_suggestions s SET status = 'expired', decided_at = $2
     WHERE s.workspace_id = $1 AND s.origin = 'review' AND s.status = 'open'
       AND s.created_at <= $3
     RETURNING s.teammate_id, s.body_key`,
    [workspaceId, now, suggestionCutoff(now)],
  );
  for (const row of rows) {
    const hash = suppressionHash(workspaceId, row.teammate_id, row.body_key);
    await suppressUntil(db, workspaceId, row.teammate_id, hash, now);
  }
}

export async function sweepSuggestions(db: Queryable, workspaceId: string, now: Date) {
  await expire(db, workspaceId, now);
  await db.query(
    `UPDATE memory_suggestions s SET status = 'withdrawn', decided_at = $2
     WHERE s.workspace_id = $1 AND s.origin = 'review' AND s.status = 'open'
       AND (NOT ${HAS_EVIDENCE} OR ${SAVED_IN_SCOPE})`,
    [workspaceId, now],
  );
  const kept = new Date(now.getTime() - MEMORY_REVIEW_DETAIL_DAYS * DAY_MS);
  await db.query(
    `DELETE FROM memory_suggestions
     WHERE workspace_id = $1 AND origin = 'review' AND status <> 'open' AND decided_at < $2`,
    [workspaceId, kept],
  );
  await db.query('DELETE FROM memory_reviews WHERE workspace_id = $1 AND started_at < $2', [
    workspaceId,
    kept,
  ]);
}

export async function sparkSuggestionCount(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  now: Date,
): Promise<number> {
  const { rows } = await db.query<{ waiting: number }>(
    `SELECT count(*)::int AS waiting FROM memory_suggestions s
     JOIN profiles p ON p.workspace_id = s.workspace_id
       AND p.memory_history AND p.memory_suggestions
     WHERE ${OPEN} AND s.teammate_id = $3`,
    [workspaceId, suggestionCutoff(now), sparkId],
  );
  return rows[0]?.waiting ?? 0;
}
