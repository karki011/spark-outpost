import {
  MEMORY_SUGGESTED_WAITING_MAX,
  memoryLineKey,
  memorySameWordsKey,
  type SuggestedLine,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import {
  suppress,
  suppressForCamp,
  suppressionHash,
  type SuppressReason,
} from '../review/suppress.ts';
import { suggestionCutoff } from '../review/sweep.ts';
import { wordingProblem } from './wording.ts';

export type SuggestedScope = { kind: 'camp'; campId: string } | { kind: 'about_me' };

const campIdOf = (scope: SuggestedScope) => (scope.kind === 'camp' ? scope.campId : null);

export function scopeHashes(workspaceId: string, scope: SuggestedScope, text: string): string[] {
  const words = `words:${memorySameWordsKey(text)}`;
  if (scope.kind === 'camp') return [suppressionHash(workspaceId, 'camp', words)];
  return [
    suppressionHash(workspaceId, null, memoryLineKey(text)),
    suppressionHash(workspaceId, null, words),
  ];
}

export function savedHash(workspaceId: string, scope: SuggestedScope, text: string): string {
  return scopeHashes(workspaceId, scope, text)[0]!;
}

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

interface Known {
  saved: Set<string>;
  suppressed: Set<string>;
  forgotten: Set<string>;
}

const placed = (campId: string | null, value: string) => `${campId ?? ''}:${value}`;

async function knownWords(db: Queryable, workspaceId: string, now: Date): Promise<Known> {
  const [camp, aboutMe, suppressed, forgotten] = await Promise.all([
    db.query<{ project_id: string; body: string }>(
      'SELECT project_id, body FROM camp_memory_lines WHERE workspace_id = $1',
      [workspaceId],
    ),
    db.query<{ text: string }>('SELECT text FROM about_me_lines WHERE workspace_id = $1', [
      workspaceId,
    ]),
    db.query<{ project_id: string | null; key_hash: string }>(
      `SELECT project_id, key_hash FROM memory_suppressions
       WHERE workspace_id = $1 AND teammate_id IS NULL AND (until IS NULL OR until >= $2)`,
      [workspaceId, now],
    ),
    db.query<{ text_key: string }>(
      'SELECT text_key FROM about_me_forgotten WHERE workspace_id = $1',
      [workspaceId],
    ),
  ]);
  return {
    saved: new Set([
      ...camp.rows.map((row) => placed(row.project_id, memorySameWordsKey(row.body))),
      ...aboutMe.rows.map((row) => placed(null, memorySameWordsKey(row.text))),
    ]),
    suppressed: new Set(suppressed.rows.map((row) => placed(row.project_id, row.key_hash))),
    forgotten: new Set(forgotten.rows.map((row) => memorySameWordsKey(row.text_key))),
  };
}

function savedIn(known: Known, scope: SuggestedScope, text: string): boolean {
  return known.saved.has(placed(campIdOf(scope), memorySameWordsKey(text)));
}

function declinedBy(known: Known, workspaceId: string, scope: SuggestedScope, text: string) {
  if (scope.kind === 'about_me' && known.forgotten.has(memorySameWordsKey(text))) return true;
  return scopeHashes(workspaceId, scope, text).some((hash) =>
    known.suppressed.has(placed(campIdOf(scope), hash)),
  );
}

export interface Standing {
  saved: boolean;
  declined: boolean;
}

export async function standingOf(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  text: string,
  now: Date,
): Promise<Standing> {
  const known = await knownWords(db, workspaceId, now);
  return {
    saved: savedIn(known, scope, text),
    declined: declinedBy(known, workspaceId, scope, text),
  };
}

async function openRows(db: Queryable, workspaceId: string): Promise<WaitingRow[]> {
  const { rows } = await db.query<WaitingRow>(
    `SELECT s.id, s.body, s.body_key, s.project_id, s.section, s.conversation_id,
       c.title AS conversation_title, s.read_outside, s.created_at
     FROM memory_suggestions s LEFT JOIN conversations c ON c.id = s.conversation_id
     WHERE ${OPEN} ORDER BY s.created_at, s.id`,
    [workspaceId],
  );
  return rows;
}

export async function waitingSuggested(
  db: Queryable,
  workspaceId: string,
  now: Date,
  scope?: SuggestedScope,
): Promise<WaitingRow[]> {
  const cutoff = suggestionCutoff(now);
  const wanted = scope ? campIdOf(scope) : undefined;
  const rows = (await openRows(db, workspaceId)).filter(
    (row) => row.created_at > cutoff && (wanted === undefined || row.project_id === wanted),
  );
  if (rows.length === 0) return rows;
  const known = await knownWords(db, workspaceId, now);
  return rows.filter(
    (row) =>
      wordingProblem(row.body) === null &&
      !savedIn(known, scopeOf(row), row.body) &&
      !declinedBy(known, workspaceId, scopeOf(row), row.body),
  );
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

async function withdraw(db: Queryable, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = now()
     WHERE id IN (SELECT s.id FROM memory_suggestions s
       WHERE s.id = ANY($1::uuid[]) AND s.status = 'open' FOR UPDATE OF s SKIP LOCKED)`,
    [ids],
  );
}

export async function retireSavedSuggested(db: Queryable, workspaceId: string): Promise<void> {
  const rows = await openRows(db, workspaceId);
  if (rows.length === 0) return;
  const known = await knownWords(db, workspaceId, new Date());
  await withdraw(
    db,
    rows.filter((row) => savedIn(known, scopeOf(row), row.body)).map((row) => row.id),
  );
}

export async function retireSuggestedWords(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  text: string,
): Promise<void> {
  const words = memorySameWordsKey(text);
  const rows = await openRows(db, workspaceId);
  await withdraw(
    db,
    rows
      .filter((row) => row.project_id === campIdOf(scope))
      .filter((row) => memorySameWordsKey(row.body) === words)
      .map((row) => row.id),
  );
}

export async function suppressIn(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  text: string,
  reason: SuppressReason,
): Promise<void> {
  for (const hash of scopeHashes(workspaceId, scope, text)) {
    if (scope.kind === 'camp') await suppressForCamp(db, workspaceId, scope.campId, hash, reason);
    else await suppress(db, workspaceId, null, hash, reason);
  }
  await retireSuggestedWords(db, workspaceId, scope, text);
}

async function moveSuppressions(db: Queryable, workspaceId: string, from: string, to: string) {
  await db.query(
    `UPDATE memory_suppressions s SET project_id = $3, removed_at = NULL
     WHERE s.workspace_id = $1 AND s.project_id = $2 AND NOT EXISTS (
       SELECT 1 FROM memory_suppressions held
       WHERE held.project_id = $3 AND held.key_hash = s.key_hash)`,
    [workspaceId, from, to],
  );
  await db.query('DELETE FROM memory_suppressions WHERE workspace_id = $1 AND project_id = $2', [
    workspaceId,
    from,
  ]);
}

export async function moveSuggested(
  db: Queryable,
  workspaceId: string,
  fromCampId: string,
  toCampId: string,
  now: Date,
): Promise<void> {
  await moveSuppressions(db, workspaceId, fromCampId, toCampId);
  const from: SuggestedScope = { kind: 'camp', campId: fromCampId };
  const to: SuggestedScope = { kind: 'camp', campId: toCampId };
  const waiting = await waitingSuggested(db, workspaceId, now, to);
  const taken = new Set(waiting.map((row) => memorySameWordsKey(row.body)));
  const candidates = await waitingSuggested(db, workspaceId, now, from);
  const fresh: typeof candidates = [];
  for (const row of candidates) {
    const standing = await standingOf(db, workspaceId, to, row.body, now);
    if (!taken.has(memorySameWordsKey(row.body)) && !standing.saved && !standing.declined) {
      fresh.push(row);
    }
  }
  const moving = fresh.slice(0, Math.max(0, MEMORY_SUGGESTED_WAITING_MAX - waiting.length));
  const shown = new Set(waiting.map((row) => row.id));
  const movingKeys = new Set(moving.map((row) => row.body_key));
  const blocking = (await openRows(db, workspaceId)).filter(
    (row) => row.project_id === toCampId && !shown.has(row.id) && movingKeys.has(row.body_key),
  );
  await withdraw(
    db,
    blocking.map((row) => row.id),
  );
  await db.query(
    `UPDATE memory_suggestions SET project_id = $2, removed_at = NULL
     WHERE id = ANY($1::uuid[]) AND status = 'open'`,
    [moving.map((row) => row.id), toCampId],
  );
  await db.query(
    `UPDATE memory_suggestions s SET status = 'withdrawn', decided_at = now()
     WHERE ${OPEN} AND s.project_id = $2`,
    [workspaceId, fromCampId],
  );
}

export async function parkSuggested(db: Queryable, campId: string): Promise<void> {
  await db.query('UPDATE memory_suggestions SET removed_at = now() WHERE project_id = $1', [
    campId,
  ]);
  await db.query('UPDATE memory_suppressions SET removed_at = now() WHERE project_id = $1', [
    campId,
  ]);
}

export async function returnSuggested(db: Queryable, campId: string): Promise<void> {
  await db.query('UPDATE memory_suggestions SET removed_at = NULL WHERE project_id = $1', [campId]);
  await db.query('UPDATE memory_suppressions SET removed_at = NULL WHERE project_id = $1', [
    campId,
  ]);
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
}

export async function sweepSuggested(db: Queryable, now: Date): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions SET status = 'expired', decided_at = $1
     WHERE origin = 'agent' AND status = 'open' AND created_at <= $2`,
    [now, suggestionCutoff(now)],
  );
  for (const table of ['memory_suggestions', 'memory_suppressions']) {
    await db.query(`DELETE FROM ${table} WHERE removed_at < $1::timestamptz - interval '1 day'`, [
      now,
    ]);
  }
}
