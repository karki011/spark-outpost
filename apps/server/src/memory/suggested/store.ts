import type { SuggestedLine } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import {
  suppress,
  suppressForCamp,
  suppressionHash,
  type SuppressReason,
} from '../review/suppress.ts';
import { suggestionCutoff } from '../review/sweep.ts';

export type SuggestedScope = { kind: 'camp'; campId: string } | { kind: 'about_me' };

export function scopeHash(workspaceId: string, scope: SuggestedScope, key: string): string {
  return suppressionHash(workspaceId, scope.kind === 'camp' ? 'camp' : null, key);
}

const ABOUT_ME_KEY = `lower(regexp_replace(
  btrim(regexp_replace(l.text, '\\s+', ' ', 'g')), '[.!?]+$', ''))`;

const SAVED = `CASE WHEN s.project_id IS NULL
  THEN EXISTS (SELECT 1 FROM about_me_lines l
    WHERE l.workspace_id = s.workspace_id AND ${ABOUT_ME_KEY} = s.body_key)
  ELSE EXISTS (SELECT 1 FROM camp_memory_lines l
    WHERE l.project_id = s.project_id AND l.body_key = s.body_key)
END`;

const FORGOTTEN = `(s.project_id IS NULL AND EXISTS (SELECT 1 FROM about_me_forgotten f
  WHERE f.workspace_id = s.workspace_id AND f.text_key = s.body_key))`;

const OPEN = `s.workspace_id = $1 AND s.origin = 'agent' AND s.status = 'open'`;

export interface WaitingRow {
  id: string;
  body: string;
  body_key: string;
  project_id: string | null;
  section: SuggestedLine['section'];
  conversation_id: string | null;
  conversation_title: string | null;
  read_outside: boolean;
  created_at: Date;
}

export function scopeOf(row: Pick<WaitingRow, 'project_id'>): SuggestedScope {
  return row.project_id ? { kind: 'camp', campId: row.project_id } : { kind: 'about_me' };
}

const sameScope = (row: WaitingRow, scope: SuggestedScope) =>
  row.project_id === (scope.kind === 'camp' ? scope.campId : null);

async function suppressedIn(db: Queryable, workspaceId: string, now: Date): Promise<Set<string>> {
  const { rows } = await db.query<{ project_id: string | null; key_hash: string }>(
    `SELECT project_id, key_hash FROM memory_suppressions
     WHERE workspace_id = $1 AND teammate_id IS NULL AND (until IS NULL OR until >= $2)`,
    [workspaceId, now],
  );
  return new Set(rows.map((row) => `${row.project_id ?? ''}:${row.key_hash}`));
}

export async function declinedIn(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  key: string,
  now: Date,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM memory_suppressions
     WHERE workspace_id = $1 AND teammate_id IS NULL AND project_id IS NOT DISTINCT FROM $2
       AND key_hash = $3 AND (until IS NULL OR until >= $4)
     UNION ALL
     SELECT 1 FROM about_me_forgotten
     WHERE $2::uuid IS NULL AND workspace_id = $1 AND text_key = $5`,
    [
      workspaceId,
      scope.kind === 'camp' ? scope.campId : null,
      scopeHash(workspaceId, scope, key),
      now,
      key,
    ],
  );
  return rows.length > 0;
}

export async function waitingSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
  scope?: SuggestedScope,
): Promise<WaitingRow[]> {
  const { rows } = await db.query<WaitingRow>(
    `SELECT s.id, s.body, s.body_key, s.project_id, s.section, s.conversation_id,
       c.title AS conversation_title, s.read_outside, s.created_at
     FROM memory_suggestions s LEFT JOIN conversations c ON c.id = s.conversation_id
     WHERE ${OPEN} AND s.created_at > $2 AND NOT ${SAVED} AND NOT ${FORGOTTEN}
     ORDER BY s.created_at, s.id`,
    [workspaceId, suggestionCutoff(now)],
  );
  const inScope = scope ? rows.filter((row) => sameScope(row, scope)) : rows;
  if (inScope.length === 0) return inScope;
  const suppressed = await suppressedIn(db, workspaceId, now);
  return inScope.filter((row) => {
    const hash = scopeHash(workspaceId, scopeOf(row), row.body_key);
    return !suppressed.has(`${row.project_id ?? ''}:${hash}`);
  });
}

export function lineOf(row: WaitingRow): SuggestedLine {
  return {
    id: row.id,
    text: row.body,
    section: row.section,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    readOutside: row.read_outside,
    createdAt: row.created_at.toISOString(),
  };
}

export async function campSuggested(
  db: Queryable,
  workspaceId: string,
  campId: string,
  now: Date,
): Promise<SuggestedLine[]> {
  const rows = await waitingSuggested(db, workspaceId, now, { kind: 'camp', campId });
  return rows.map(lineOf);
}

export async function aboutMeSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<SuggestedLine[]> {
  return (await waitingSuggested(db, workspaceId, now, { kind: 'about_me' })).map(lineOf);
}

export async function campSuggestedCounts(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const row of await waitingSuggested(db, workspaceId, now)) {
    if (row.project_id) counts.set(row.project_id, (counts.get(row.project_id) ?? 0) + 1);
  }
  return counts;
}

export async function retireSavedSuggested(db: Queryable, workspaceId: string): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = now()
     WHERE id IN (SELECT s.id FROM memory_suggestions s WHERE ${OPEN} AND ${SAVED}
       FOR UPDATE OF s SKIP LOCKED)`,
    [workspaceId],
  );
}

export async function retireSuggestedWords(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  key: string,
): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = now()
     WHERE id IN (SELECT s.id FROM memory_suggestions s
       WHERE ${OPEN} AND s.project_id IS NOT DISTINCT FROM $2 AND s.body_key = $3
       FOR UPDATE OF s SKIP LOCKED)`,
    [workspaceId, scope.kind === 'camp' ? scope.campId : null, key],
  );
}

export async function suppressIn(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  key: string,
  reason: SuppressReason,
): Promise<void> {
  const hash = scopeHash(workspaceId, scope, key);
  if (scope.kind === 'camp') await suppressForCamp(db, workspaceId, scope.campId, hash, reason);
  else await suppress(db, workspaceId, null, hash, reason);
  await retireSuggestedWords(db, workspaceId, scope, key);
}

export async function moveSuggested(
  db: Queryable,
  workspaceId: string,
  fromCampId: string,
  toCampId: string,
): Promise<void> {
  await db.query(
    `UPDATE memory_suppressions s SET project_id = $3
     WHERE s.workspace_id = $1 AND s.project_id = $2 AND NOT EXISTS (
       SELECT 1 FROM memory_suppressions held
       WHERE held.project_id = $3 AND held.key_hash = s.key_hash)`,
    [workspaceId, fromCampId, toCampId],
  );
  await db.query('DELETE FROM memory_suppressions WHERE workspace_id = $1 AND project_id = $2', [
    workspaceId,
    fromCampId,
  ]);
  await db.query(
    `UPDATE memory_suggestions s SET project_id = $3
     WHERE ${OPEN} AND s.project_id = $2 AND NOT EXISTS (
       SELECT 1 FROM memory_suggestions held
       WHERE held.workspace_id = s.workspace_id AND held.origin = 'agent'
         AND held.status = 'open' AND held.project_id = $3 AND held.body_key = s.body_key)`,
    [workspaceId, fromCampId, toCampId],
  );
  await db.query(
    `UPDATE memory_suggestions s SET status = 'withdrawn', decided_at = now()
     WHERE ${OPEN} AND s.project_id = $2`,
    [workspaceId, fromCampId],
  );
  await retireSavedSuggested(db, workspaceId);
}

export async function retireOldSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions s SET status = 'expired', decided_at = $2
     WHERE ${OPEN} AND s.created_at <= $3`,
    [workspaceId, now, suggestionCutoff(now)],
  );
  await db.query(
    `DELETE FROM memory_suggestions s
     WHERE s.workspace_id = $1 AND s.origin = 'agent' AND s.status <> 'open'
       AND s.decided_at < $2`,
    [workspaceId, suggestionCutoff(now)],
  );
}
