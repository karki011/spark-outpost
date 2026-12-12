import type { SuggestedThread } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';
import { notifyThreadsChanged } from './threads.ts';

export const CLAIM_STALE_SECONDS = 120;

export interface StoredSuggestion {
  id: string;
  askId: string;
  title: string;
  line: string;
  conversationId: string;
  campConversationId: string;
  fromConversationId: string | null;
  fromTitle: string;
  startedAt: Date | null;
}

interface SuggestionRow {
  id: string;
  ask_id: string;
  title: string;
  line: string;
  conversation_id: string;
  to_conversation_id: string;
  from_conversation_id: string | null;
  from_title: string;
  started_at: Date | null;
}

const SELECT_SUGGESTION = `SELECT s.id, s.ask_id, s.title, s.line, s.conversation_id, s.started_at,
    a.to_conversation_id, a.from_conversation_id,
    COALESCE(sender.title, a.from_title) AS from_title
  FROM thread_suggestions s
  JOIN chat_asks a ON a.id = s.ask_id
  LEFT JOIN conversations sender ON sender.id = a.from_conversation_id`;

function stored(row: SuggestionRow): StoredSuggestion {
  return {
    id: row.id,
    askId: row.ask_id,
    title: row.title,
    line: row.line,
    conversationId: row.conversation_id,
    campConversationId: row.to_conversation_id,
    fromConversationId: row.from_conversation_id,
    fromTitle: row.from_title,
    startedAt: row.started_at,
  };
}

export function newSuggestionIds(count: number): string[] {
  return Array.from({ length: count }, () => newId());
}

export async function insertSuggestions(
  db: Queryable,
  askId: string,
  suggested: readonly SuggestedThread[],
  ids: readonly string[],
): Promise<void> {
  for (const [position, item] of suggested.entries()) {
    await db.query(
      `INSERT INTO thread_suggestions (id, ask_id, position, title, line, conversation_id)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [ids[position] ?? newId(), askId, position, item.title, item.line, newId()],
    );
  }
}

export async function suggestionIdsOf(db: Queryable, askId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM thread_suggestions WHERE ask_id = $1 ORDER BY position',
    [askId],
  );
  return rows.map((row) => row.id);
}

export async function suggestionsById(
  db: Queryable,
  ids: readonly string[],
): Promise<StoredSuggestion[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<SuggestionRow>(
    `${SELECT_SUGGESTION} WHERE s.id = ANY($1::uuid[])`,
    [ids],
  );
  return rows.map(stored);
}

export async function getSuggestion(db: Queryable, id: string): Promise<StoredSuggestion | null> {
  return (await suggestionsById(db, [id]))[0] ?? null;
}

export async function userStartedThreadIds(
  db: Queryable,
  threadIds: readonly string[],
): Promise<Set<string>> {
  if (threadIds.length === 0) return new Set();
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT conversation_id FROM thread_suggestions
     WHERE conversation_id = ANY($1::uuid[]) AND started_by = 'user'`,
    [threadIds],
  );
  return new Set(rows.map((row) => row.conversation_id));
}

export async function claimSuggestion(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE thread_suggestions SET claimed_at = now()
     WHERE id = $1 AND started_at IS NULL
       AND (claimed_at IS NULL OR claimed_at < now() - make_interval(secs => $2))`,
    [id, CLAIM_STALE_SECONDS],
  );
  return rowCount === 1;
}

export async function markSuggestionStarted(
  db: Queryable,
  id: string,
  by: 'user' | 'agent',
): Promise<void> {
  const { rows } = await db.query<{ to_id: string; from_id: string | null }>(
    `UPDATE thread_suggestions s SET started_at = now(), started_by = $2, claimed_at = NULL
     FROM chat_asks a
     WHERE s.id = $1 AND s.started_at IS NULL AND a.id = s.ask_id
     RETURNING a.to_conversation_id AS to_id, a.from_conversation_id AS from_id`,
    [id, by],
  );
  const ends = rows[0];
  if (!ends) return;
  await notifyThreadsChanged(db, ends.to_id);
  if (ends.from_id) await notifyThreadsChanged(db, ends.from_id);
}

export async function releaseSuggestion(db: Queryable, id: string): Promise<void> {
  await db.query(
    'UPDATE thread_suggestions SET claimed_at = NULL WHERE id = $1 AND started_at IS NULL',
    [id],
  );
}

export const ASK_SUGGESTIONS = `COALESCE((
    SELECT json_agg(json_build_object(
      'id', s.id, 'title', s.title, 'line', s.line,
      'startedAt', s.started_at, 'startedBy', s.started_by,
      'thread', CASE WHEN s.started_at IS NOT NULL AND t.id IS NOT NULL
        THEN json_build_object('id', t.id, 'title', t.title) END
    ) ORDER BY s.position)
    FROM thread_suggestions s LEFT JOIN conversations t ON t.id = s.conversation_id
    WHERE s.ask_id = a.id
  ), '[]'::json)`;
