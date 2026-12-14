import { CHAT_REVIEW_PROMPT_VERSION, type ChatOutcome } from '@spark-outpost/contracts';
import type { ChatReviewResult } from '../suggestions/review-parse.ts';
import type { ReviewChat, ReviewMessage } from '../suggestions/review-prompt.ts';
import type { StoredHabit } from '../suggestions/suggest-prompt.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { newId } from './ids.ts';

export const REVIEW_MAX_ATTEMPTS = 2;

export const TYPED_RUN = `(r.source IS NULL OR r.source IN ('ui', 'e2e', 'bench', 'queue', 'voice'))`;

const LAST_ACTIVITY = `JOIN LATERAL (
    SELECT date_trunc('milliseconds',
        max(GREATEST(r.created_at, COALESCE(r.finished_at, r.created_at)))) AS last_at,
      bool_or(r.status IN ('queued', 'running', 'awaiting_approval')) AS busy,
      bool_or(${TYPED_RUN}) AS typed
    FROM runs r WHERE r.conversation_id = c.id AND r.parent_run_id IS NULL
  ) a ON true
  LEFT JOIN chat_reviews v ON v.conversation_id = c.id`;

const WAITING = `FROM conversations c ${LAST_ACTIVITY}
  WHERE c.workspace_id = $1 AND c.kind = 'chat' AND c.session_type = 'chat'
    AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.assistant_conversation_id = c.id)
    AND a.typed AND NOT a.busy AND a.last_at >= $2 AND a.last_at <= $3
    AND (v.conversation_id IS NULL
      OR a.last_at > v.reviewed_through
      OR (v.state = 'failed' AND v.attempts < ${REVIEW_MAX_ATTEMPTS}))`;

export interface ReviewWindow {
  since: Date;
  quietBefore: Date;
}

export async function waitingChatIds(
  db: Queryable,
  workspaceId: string,
  window: ReviewWindow,
  limit: number,
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT c.id ${WAITING} ORDER BY a.last_at DESC LIMIT $4`,
    [workspaceId, window.since, window.quietBefore, limit],
  );
  return rows.map((row) => row.id);
}

export async function waitingChatCount(
  db: Queryable,
  workspaceId: string,
  window: ReviewWindow,
): Promise<number> {
  const { rows } = await db.query<{ chats: number }>(`SELECT count(*)::int AS chats ${WAITING}`, [
    workspaceId,
    window.since,
    window.quietBefore,
  ]);
  return rows[0]?.chats ?? 0;
}

interface MessageRow {
  id: string;
  title: string;
  last_at: Date;
  message_id: string | null;
  role: 'user' | 'assistant' | null;
  content: string | null;
  typed: boolean | null;
}

export async function loadReviewChats(
  db: Queryable,
  ids: readonly string[],
  perChat: number,
  since: Date | null = null,
): Promise<ReviewChat[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<MessageRow>(
    `SELECT c.id, c.title, a.last_at, m.id AS message_id, m.role, m.content,
       (m.role = 'user' AND r.id IS NOT NULL AND ${TYPED_RUN}) AS typed
     FROM conversations c ${LAST_ACTIVITY}
     LEFT JOIN LATERAL (
       SELECT n.id, n.role, n.content, n.created_at FROM messages n
       WHERE n.conversation_id = c.id
         AND (v.labelled_through IS NULL OR n.created_at > v.labelled_through)
         AND ($3::timestamptz IS NULL OR n.created_at >= $3)
       ORDER BY n.created_at DESC LIMIT $2
     ) m ON true
     LEFT JOIN runs r ON r.user_message_id = m.id AND r.parent_run_id IS NULL
     WHERE c.id = ANY($1::uuid[])
     ORDER BY a.last_at DESC, c.id, m.created_at`,
    [ids, perChat, since],
  );
  const chats = new Map<string, ReviewChat>();
  for (const row of rows) {
    const chat = chats.get(row.id) ?? {
      id: row.id,
      title: row.title,
      through: row.last_at.toISOString(),
      messages: [] as ReviewMessage[],
    };
    chats.set(row.id, chat);
    if (row.message_id === null || row.role === null) continue;
    chat.messages.push({
      id: row.message_id,
      role: row.role,
      typed: row.typed ?? false,
      content: row.content ?? '',
    });
  }
  return [...chats.values()];
}

async function saveReview(
  client: Queryable,
  workspaceId: string,
  result: ChatReviewResult,
): Promise<void> {
  const { rowCount } = await client.query(
    `INSERT INTO chat_reviews (conversation_id, workspace_id, prompt_version, state, outcome,
       reviewed_through, labelled_through)
     SELECT c.id, $2, $3, $4, $5, $6::timestamptz,
       CASE WHEN $4 <> 'failed' THEN $6::timestamptz END
     FROM conversations c WHERE c.id = $1
     ON CONFLICT (conversation_id) DO UPDATE SET
       prompt_version = EXCLUDED.prompt_version,
       state = EXCLUDED.state,
       outcome = CASE WHEN EXCLUDED.state = 'labelled' THEN EXCLUDED.outcome
         ELSE chat_reviews.outcome END,
       attempts = CASE
         WHEN EXCLUDED.state = 'failed'
           AND chat_reviews.state = 'failed'
           AND chat_reviews.reviewed_through = EXCLUDED.reviewed_through
         THEN chat_reviews.attempts + 1 ELSE 1 END,
       reviewed_through = EXCLUDED.reviewed_through,
       labelled_through = COALESCE(EXCLUDED.labelled_through, chat_reviews.labelled_through),
       created_at = now()
     WHERE chat_reviews.state = 'failed'
       OR chat_reviews.reviewed_through < EXCLUDED.reviewed_through`,
    [
      result.chatId,
      workspaceId,
      CHAT_REVIEW_PROMPT_VERSION,
      result.state,
      result.outcome,
      result.through,
    ],
  );
  if (rowCount !== 1) return;
  for (const habit of result.habits) {
    await client.query(
      `INSERT INTO chat_review_habits (id, workspace_id, conversation_id, message_id, kind, text)
       SELECT $1, $2, $3, m.id, $5, $6 FROM messages m
       WHERE m.id = $4 AND m.conversation_id = $3`,
      [newId(), workspaceId, result.chatId, habit.messageId, habit.kind, habit.text],
    );
  }
}

export async function saveReviews(
  db: Db,
  workspaceId: string,
  results: readonly ChatReviewResult[],
): Promise<void> {
  for (const result of results) {
    await withTransaction(db, (client) => saveReview(client, workspaceId, result));
  }
}

export async function stillWaiting(
  client: Queryable,
  sent: readonly { chatId: string; through: string }[],
): Promise<boolean> {
  if (sent.length === 0) return true;
  const { rows } = await client.query<{ waiting: number }>(
    `SELECT count(*)::int AS waiting
     FROM unnest($1::uuid[], $2::timestamptz[]) AS s (id, through)
     JOIN conversations c ON c.id = s.id
     LEFT JOIN chat_reviews v ON v.conversation_id = c.id
     WHERE v.conversation_id IS NULL
       OR v.reviewed_through < s.through
       OR (v.state = 'failed' AND v.attempts < ${REVIEW_MAX_ATTEMPTS})`,
    [sent.map((chat) => chat.chatId), sent.map((chat) => chat.through)],
  );
  return rows[0]?.waiting === sent.length;
}

export async function unusedHabits(
  db: Queryable,
  workspaceId: string,
  limit: number,
): Promise<StoredHabit[]> {
  const { rows } = await db.query<{
    id: string;
    conversation_id: string;
    kind: StoredHabit['kind'];
    text: string;
  }>(
    `SELECT k.id, k.conversation_id, k.kind, k.text FROM chat_review_habits k
     WHERE k.workspace_id = $1
       AND NOT EXISTS (SELECT 1 FROM chat_suggestion_habits s WHERE s.habit_id = k.id)
     ORDER BY k.created_at DESC LIMIT $2`,
    [workspaceId, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    text: row.text,
  }));
}

export interface ReviewCounts {
  reviewed: number;
  outcomes: { outcome: ChatOutcome; chats: number }[];
}

export async function reviewCounts(
  db: Queryable,
  workspaceId: string,
  since: Date,
): Promise<ReviewCounts> {
  const { rows } = await db.query<{ outcome: ChatOutcome | null; chats: number }>(
    `SELECT outcome, count(*)::int AS chats FROM chat_reviews
     WHERE workspace_id = $1 AND reviewed_through >= $2 AND state <> 'failed'
     GROUP BY outcome ORDER BY count(*) DESC, outcome`,
    [workspaceId, since],
  );
  return {
    reviewed: rows.reduce((sum, row) => sum + row.chats, 0),
    outcomes: rows.flatMap((row) =>
      row.outcome ? [{ outcome: row.outcome, chats: row.chats }] : [],
    ),
  };
}
