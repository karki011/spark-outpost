import type { SuggestedLine } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { suppressionHash } from '../review/suppress.ts';
import { SAVED_IN_SCOPE, suggestionCutoff } from '../review/sweep.ts';

export type SuggestedScope = { kind: 'camp'; campId: string } | { kind: 'about_me' };

export function scopeHash(workspaceId: string, scope: SuggestedScope, key: string): string {
  const owner = scope.kind === 'camp' ? `camp:${scope.campId}` : null;
  return suppressionHash(workspaceId, owner, key);
}

export const WAITING = `s.workspace_id = $1 AND s.origin = 'agent' AND s.status = 'open'
  AND s.created_at > $2`;

const NOT_IN_BRIEFING = `NOT EXISTS (SELECT 1 FROM camp_memory_lines l
  WHERE l.project_id = s.project_id AND l.body_key = s.body_key)`;

const LINES = `SELECT s.id, s.body, s.section, s.conversation_id,
    c.title AS conversation_title, s.read_outside, s.created_at
  FROM memory_suggestions s LEFT JOIN conversations c ON c.id = s.conversation_id`;

interface LineRow {
  id: string;
  body: string;
  section: SuggestedLine['section'];
  conversation_id: string | null;
  conversation_title: string | null;
  read_outside: boolean;
  created_at: Date;
}

function lineOf(row: LineRow): SuggestedLine {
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
  const { rows } = await db.query<LineRow>(
    `${LINES} WHERE ${WAITING} AND s.project_id = $3 AND ${NOT_IN_BRIEFING}
     ORDER BY s.created_at, s.id`,
    [workspaceId, suggestionCutoff(now), campId],
  );
  return rows.map(lineOf);
}

export async function aboutMeSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<SuggestedLine[]> {
  const { rows } = await db.query<LineRow>(
    `${LINES} WHERE ${WAITING} AND s.target_kind = 'about_me' AND NOT ${SAVED_IN_SCOPE}
     ORDER BY s.created_at, s.id`,
    [workspaceId, suggestionCutoff(now)],
  );
  return rows.map(lineOf);
}

export async function campSuggestedCounts(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<Map<string, number>> {
  const { rows } = await db.query<{ project_id: string; waiting: number }>(
    `SELECT s.project_id, count(*)::int AS waiting FROM memory_suggestions s
     WHERE ${WAITING} AND s.project_id IS NOT NULL AND ${NOT_IN_BRIEFING}
     GROUP BY s.project_id`,
    [workspaceId, suggestionCutoff(now)],
  );
  return new Map(rows.map((row) => [row.project_id, row.waiting]));
}

export async function retireOldSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions s SET status = 'expired', decided_at = $2
     WHERE s.workspace_id = $1 AND s.origin = 'agent' AND s.status = 'open'
       AND s.created_at <= $3`,
    [workspaceId, now, suggestionCutoff(now)],
  );
  await db.query(
    `DELETE FROM memory_suggestions s
     WHERE s.workspace_id = $1 AND s.origin = 'agent' AND s.status <> 'open'
       AND s.decided_at < $2`,
    [workspaceId, suggestionCutoff(now)],
  );
}
