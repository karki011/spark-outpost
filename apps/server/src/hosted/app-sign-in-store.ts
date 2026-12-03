import type { Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import type { HostedUser } from './store.ts';

export const APP_REQUEST_TTL_SECONDS = 10 * 60;
export const APP_CODE_TTL_SECONDS = 60;
export const APP_TOKEN_IDLE_SECONDS = 30 * 24 * 60 * 60;
export const APP_TOKEN_MAX_SECONDS = 90 * 24 * 60 * 60;

export interface NewAppRequest {
  requestHash: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  device: string;
}

export interface PendingAppRequest {
  device: string;
  expiresAt: Date;
}

export interface AnsweredAppRequest {
  redirectUri: string;
  state: string;
}

export interface RedeemedCode {
  userId: string;
  codeChallenge: string;
  redirectUri: string;
  device: string;
  live: boolean;
}

export async function createAppRequest(
  db: Db,
  workspaceId: string,
  request: NewAppRequest,
): Promise<void> {
  await db.query(
    `DELETE FROM hosted_app_requests
     WHERE expires_at <= now() AND (code_expires_at IS NULL OR code_expires_at <= now())`,
  );
  await db.query(
    `INSERT INTO hosted_app_requests
       (id, workspace_id, request_hash, redirect_uri, state, code_challenge, device, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))`,
    [
      newId(),
      workspaceId,
      request.requestHash,
      request.redirectUri,
      request.state,
      request.codeChallenge,
      request.device,
      APP_REQUEST_TTL_SECONDS,
    ],
  );
}

export async function pendingAppRequest(
  db: Db,
  workspaceId: string,
  requestHash: string,
): Promise<PendingAppRequest | null> {
  const { rows } = await db.query<{ device: string; expires_at: Date }>(
    `SELECT device, expires_at FROM hosted_app_requests
     WHERE workspace_id = $1 AND request_hash = $2 AND user_id IS NULL AND expires_at > now()`,
    [workspaceId, requestHash],
  );
  const row = rows[0];
  return row ? { device: row.device, expiresAt: row.expires_at } : null;
}

export async function allowAppRequest(
  db: Db,
  workspaceId: string,
  requestHash: string,
  userId: string,
  codeHash: string,
): Promise<AnsweredAppRequest | null> {
  const { rows } = await db.query<{ redirect_uri: string; state: string }>(
    `UPDATE hosted_app_requests
     SET user_id = $3, code_hash = $4, code_expires_at = now() + make_interval(secs => $5)
     WHERE workspace_id = $1 AND request_hash = $2 AND user_id IS NULL AND expires_at > now()
     RETURNING redirect_uri, state`,
    [workspaceId, requestHash, userId, codeHash, APP_CODE_TTL_SECONDS],
  );
  const row = rows[0];
  return row ? { redirectUri: row.redirect_uri, state: row.state } : null;
}

export async function cancelAppRequest(
  db: Db,
  workspaceId: string,
  requestHash: string,
): Promise<AnsweredAppRequest | null> {
  const { rows } = await db.query<{ redirect_uri: string; state: string }>(
    `DELETE FROM hosted_app_requests
     WHERE workspace_id = $1 AND request_hash = $2 AND user_id IS NULL AND expires_at > now()
     RETURNING redirect_uri, state`,
    [workspaceId, requestHash],
  );
  const row = rows[0];
  return row ? { redirectUri: row.redirect_uri, state: row.state } : null;
}

export async function redeemAppCode(
  db: Db,
  workspaceId: string,
  codeHash: string,
): Promise<RedeemedCode | null> {
  const { rows } = await db.query<{
    user_id: string;
    code_challenge: string;
    redirect_uri: string;
    device: string;
    live: boolean;
  }>(
    `DELETE FROM hosted_app_requests
     WHERE workspace_id = $1 AND code_hash = $2 AND user_id IS NOT NULL
     RETURNING user_id, code_challenge, redirect_uri, device, code_expires_at > now() AS live`,
    [workspaceId, codeHash],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    codeChallenge: row.code_challenge,
    redirectUri: row.redirect_uri,
    device: row.device,
    live: row.live,
  };
}

export async function createAppToken(
  db: Db,
  userId: string,
  tokenHash: string,
  device: string,
): Promise<Date> {
  await db.query(
    `DELETE FROM hosted_app_tokens
     WHERE expires_at <= now() OR last_seen_at <= now() - make_interval(secs => $1)`,
    [APP_TOKEN_IDLE_SECONDS],
  );
  const { rows } = await db.query<{ expires_at: Date }>(
    `INSERT INTO hosted_app_tokens (id, user_id, token_hash, device, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
     RETURNING expires_at`,
    [newId(), userId, tokenHash, device, APP_TOKEN_MAX_SECONDS],
  );
  return rows[0]!.expires_at;
}

export async function appTokenUser(
  db: Db,
  workspaceId: string,
  tokenHash: string,
): Promise<HostedUser | null> {
  const { rows } = await db.query<HostedUser>(
    `UPDATE hosted_app_tokens t SET last_seen_at = now()
     FROM hosted_users u
     WHERE t.token_hash = $1 AND u.id = t.user_id AND u.workspace_id = $2
       AND t.expires_at > now()
       AND t.last_seen_at > now() - make_interval(secs => $3)
     RETURNING u.id, u.email, u.name, u.role`,
    [tokenHash, workspaceId, APP_TOKEN_IDLE_SECONDS],
  );
  return rows[0] ?? null;
}

export async function revokeAppToken(db: Db, tokenHash: string): Promise<void> {
  await db.query(`DELETE FROM hosted_app_tokens WHERE token_hash = $1`, [tokenHash]);
}

export async function endUserAppTokens(db: Db, userId: string): Promise<void> {
  await db.query(`DELETE FROM hosted_app_tokens WHERE user_id = $1`, [userId]);
}
