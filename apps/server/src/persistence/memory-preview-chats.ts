import type {
  MemoryPreviewCoverage,
  MemoryPreviewExclusion,
  MemoryPreviewTarget,
} from '@spark-outpost/contracts';
import { REVIEW_MAX_ATTEMPTS, TYPED_RUN } from './chat-reviews.ts';
import type { Queryable } from './db.ts';

export interface PreviewScope {
  workspaceId: string;
  since: Date | null;
  includeArchived: boolean;
}

const chatsIn = (campConversations: boolean) => `WITH chats AS (
  SELECT c.id, c.teammate_id, c.spark_deleted_at, a.last_at, v.labelled_through,
    CASE
      WHEN c.session_type <> 'chat' THEN 'terminal'
      WHEN c.kind = 'crew' THEN 'builder'
      WHEN EXISTS (SELECT 1 FROM profiles p WHERE p.assistant_conversation_id = c.id)
        THEN 'assistant'
      ${
        campConversations
          ? ''
          : `WHEN EXISTS (SELECT 1 FROM projects p WHERE p.camp_conversation_id = c.id)
        THEN 'camp_conversation'`
      }
      WHEN c.archived_at IS NOT NULL AND NOT $3::boolean THEN 'archived'
      WHEN NOT COALESCE(a.typed, false) THEN 'not_typed'
      WHEN NOT COALESCE(a.typed_in_range, false) THEN 'before_range'
      WHEN a.busy THEN 'working'
    END AS reason,
    CASE
      WHEN v.conversation_id IS NULL OR a.last_at > v.reviewed_through
        OR (v.state = 'failed' AND v.attempts < ${REVIEW_MAX_ATTEMPTS}) THEN 'left'
      WHEN v.state = 'failed' THEN 'unreadable'
      ELSE 'read'
    END AS progress
  FROM conversations c
  JOIN LATERAL (
    SELECT date_trunc('milliseconds',
        max(GREATEST(r.created_at, COALESCE(r.finished_at, r.created_at)))) AS last_at,
      bool_or(r.status IN ('queued', 'running', 'awaiting_approval')) AS busy,
      bool_or(${TYPED_RUN}) AS typed,
      bool_or(${TYPED_RUN} AND ($2::timestamptz IS NULL OR r.created_at >= $2))
        AS typed_in_range
    FROM runs r WHERE r.conversation_id = c.id AND r.parent_run_id IS NULL
  ) a ON a.last_at IS NOT NULL
  LEFT JOIN chat_reviews v ON v.conversation_id = c.id
  WHERE c.workspace_id = $1 AND c.kind IN ('chat', 'crew')
)`;

export const PREVIEW_CHATS = chatsIn(false);
export const REVIEW_CHATS = chatsIn(true);

export function scopeParams(scope: PreviewScope): [string, Date | null, boolean] {
  return [scope.workspaceId, scope.since, scope.includeArchived];
}

export async function previewCoverage(
  db: Queryable,
  scope: PreviewScope,
): Promise<MemoryPreviewCoverage> {
  const { rows } = await db.query<{
    reason: MemoryPreviewExclusion | null;
    progress: 'left' | 'unreadable' | 'read';
    chats: number;
  }>(
    `${PREVIEW_CHATS}
     SELECT reason, progress, count(*)::int AS chats FROM chats GROUP BY reason, progress`,
    scopeParams(scope),
  );
  const coverage: MemoryPreviewCoverage = {
    chats: 0,
    read: 0,
    unreadable: 0,
    left: 0,
    exclusions: [],
  };
  const excluded = new Map<MemoryPreviewExclusion, number>();
  for (const row of rows) {
    if (row.reason) {
      excluded.set(row.reason, (excluded.get(row.reason) ?? 0) + row.chats);
      continue;
    }
    coverage.chats += row.chats;
    coverage[row.progress] += row.chats;
  }
  coverage.exclusions = [...excluded]
    .map(([reason, chats]) => ({ reason, chats }))
    .sort((a, b) => b.chats - a.chats || a.reason.localeCompare(b.reason));
  return coverage;
}

export async function previewWaitingIds(
  db: Queryable,
  scope: PreviewScope,
  limit: number,
  chats = PREVIEW_CHATS,
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `${chats}
     SELECT id FROM chats WHERE reason IS NULL AND progress = 'left'
     ORDER BY last_at DESC, id LIMIT $4`,
    [...scopeParams(scope), limit],
  );
  return rows.map((row) => row.id);
}

export async function previewDestinations(
  db: Queryable,
  scope: PreviewScope,
): Promise<{ target: MemoryPreviewTarget; chats: number }[]> {
  const { rows } = await db.query<{ id: string | null; name: string | null; chats: number }>(
    `${PREVIEW_CHATS}
     SELECT t.id, t.name, count(*)::int AS chats
     FROM chats x LEFT JOIN teammates t ON t.id = x.teammate_id
     WHERE x.reason IS NULL
       AND (x.teammate_id IS NOT NULL OR x.spark_deleted_at IS NULL
         OR x.last_at > x.spark_deleted_at)
     GROUP BY t.id, t.name
     ORDER BY (t.id IS NOT NULL), count(*) DESC, t.name`,
    scopeParams(scope),
  );
  return rows.map((row) => ({
    target:
      row.id && row.name
        ? { kind: 'spark', sparkId: row.id, name: row.name }
        : { kind: 'about_me' },
    chats: row.chats,
  }));
}

export interface TypedMessages {
  messages: number;
  oldest: Date | null;
  newest: Date | null;
}

export async function previewTypedMessages(
  db: Queryable,
  scope: PreviewScope,
): Promise<TypedMessages> {
  const { rows } = await db.query<TypedMessages>(
    `${PREVIEW_CHATS}
     SELECT count(*)::int AS messages, min(r.created_at) AS oldest, max(r.created_at) AS newest
     FROM chats x
     JOIN runs r ON r.conversation_id = x.id AND r.parent_run_id IS NULL
       AND r.user_message_id IS NOT NULL AND ${TYPED_RUN}
       AND ($2::timestamptz IS NULL OR r.created_at >= $2)
     WHERE x.reason IS NULL`,
    scopeParams(scope),
  );
  return rows[0] ?? { messages: 0, oldest: null, newest: null };
}

export interface UnreadText {
  chats: number;
  messages: number;
  chars: number;
}

export async function previewUnreadText(
  db: Queryable,
  scope: PreviewScope,
  perChat: number,
  perMessage: number,
): Promise<UnreadText> {
  const { rows } = await db.query<UnreadText>(
    `${PREVIEW_CHATS}
     SELECT count(*)::int AS chats, COALESCE(sum(s.messages), 0)::int AS messages,
       COALESCE(sum(s.chars), 0)::int AS chars
     FROM chats x
     JOIN LATERAL (
       SELECT count(*) AS messages, sum(LEAST(char_length(n.content), $5)) AS chars
       FROM (
         SELECT m.content FROM messages m
         WHERE m.conversation_id = x.id
           AND (x.labelled_through IS NULL OR m.created_at > x.labelled_through)
           AND ($2::timestamptz IS NULL OR m.created_at >= $2)
         ORDER BY m.created_at DESC LIMIT $4
       ) n
     ) s ON true
     WHERE x.reason IS NULL AND x.progress = 'left'`,
    [...scopeParams(scope), perChat, perMessage],
  );
  return rows[0] ?? { chats: 0, messages: 0, chars: 0 };
}
