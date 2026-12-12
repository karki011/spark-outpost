import type { Queryable } from '../../persistence/db.ts';

export interface DueCallback {
  conversationId: string;
  tokenId: string;
  url: string;
  sentKey: string | null;
  pendingKey: string | null;
  attempts: number;
}

const DUE_BATCH = 50;
const CHECK_AGAIN_SECONDS = 15;
const QUIET_CAP_SECONDS = 300;

export async function saveCallback(
  db: Queryable,
  conversationId: string,
  tokenId: string,
  url: string,
): Promise<void> {
  await db.query(
    `INSERT INTO hosted_agent_callbacks (conversation_id, token_id, url) VALUES ($1, $2, $3)
     ON CONFLICT (conversation_id) DO NOTHING`,
    [conversationId, tokenId, url],
  );
}

export async function dueCallbacks(db: Queryable, workspaceId: string): Promise<DueCallback[]> {
  const { rows } = await db.query<{
    conversation_id: string;
    token_id: string;
    url: string;
    sent_key: string | null;
    pending_key: string | null;
    attempts: number;
  }>(
    `SELECT cb.conversation_id, cb.token_id, cb.url, cb.sent_key, cb.pending_key, cb.attempts
     FROM hosted_agent_callbacks cb JOIN conversations c ON c.id = cb.conversation_id
       JOIN hosted_agent_tokens t ON t.id = cb.token_id
     WHERE c.workspace_id = $1 AND c.archived_at IS NULL AND t.expires_at > now()
       AND cb.next_at <= now() AND cb.created_at > now() - interval '30 days'
     ORDER BY cb.next_at LIMIT $2`,
    [workspaceId, DUE_BATCH],
  );
  return rows.map((row) => ({
    conversationId: row.conversation_id,
    tokenId: row.token_id,
    url: row.url,
    sentKey: row.sent_key,
    pendingKey: row.pending_key,
    attempts: row.attempts,
  }));
}

export async function markSent(db: Queryable, conversationId: string, key: string): Promise<void> {
  await db.query(
    `UPDATE hosted_agent_callbacks SET sent_key = $2, pending_key = NULL, attempts = 0,
       quiet_seconds = $3::integer, next_at = now() + make_interval(secs => $3::integer) WHERE conversation_id = $1`,
    [conversationId, key, CHECK_AGAIN_SECONDS],
  );
}

export async function markChecked(
  db: Queryable,
  conversationId: string,
  quiet: boolean,
): Promise<void> {
  await db.query(
    `UPDATE hosted_agent_callbacks
     SET quiet_seconds = CASE WHEN $2::boolean THEN least(quiet_seconds * 2, $4::integer) ELSE $3::integer END,
       next_at = now() + make_interval(secs => CASE WHEN $2::boolean THEN quiet_seconds ELSE $3::integer END)
     WHERE conversation_id = $1`,
    [conversationId, quiet, CHECK_AGAIN_SECONDS, QUIET_CAP_SECONDS],
  );
}

export async function wakeCallback(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `UPDATE hosted_agent_callbacks SET quiet_seconds = $2, next_at = now()
     WHERE conversation_id = $1`,
    [conversationId, CHECK_AGAIN_SECONDS],
  );
}

export async function markFailed(
  db: Queryable,
  conversationId: string,
  key: string,
  attempts: number,
  retryInSeconds: number,
): Promise<void> {
  await db.query(
    `UPDATE hosted_agent_callbacks SET pending_key = $2, attempts = $3,
       next_at = now() + make_interval(secs => $4) WHERE conversation_id = $1`,
    [conversationId, key, attempts, retryInSeconds],
  );
}
