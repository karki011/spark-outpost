import type { Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';

export type HostedRole = 'admin' | 'member';

export interface HostedUser {
  id: string;
  email: string | null;
  name: string | null;
  role: HostedRole;
}

export interface SignInAttempt {
  nonce: string;
  codeVerifier: string;
}

export interface SignedInIdentity {
  issuer: string;
  subject: string;
  email: string | null;
  name: string | null;
  role: HostedRole;
}

export const SIGN_IN_TTL_SECONDS = 10 * 60;
export const SESSION_IDLE_SECONDS = 8 * 60 * 60;
export const SESSION_MAX_SECONDS = 7 * 24 * 60 * 60;

export async function saveSignInAttempt(
  db: Db,
  workspaceId: string,
  stateHash: string,
  attempt: SignInAttempt,
): Promise<void> {
  await db.query(`DELETE FROM hosted_sign_ins WHERE expires_at <= now()`);
  await db.query(
    `INSERT INTO hosted_sign_ins (state_hash, workspace_id, nonce, code_verifier, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [stateHash, workspaceId, attempt.nonce, attempt.codeVerifier, SIGN_IN_TTL_SECONDS],
  );
}

export async function takeSignInAttempt(
  db: Db,
  workspaceId: string,
  stateHash: string,
): Promise<SignInAttempt | null> {
  const result = await db.query<{ nonce: string; code_verifier: string; live: boolean }>(
    `DELETE FROM hosted_sign_ins WHERE state_hash = $1 AND workspace_id = $2
     RETURNING nonce, code_verifier, expires_at > now() AS live`,
    [stateHash, workspaceId],
  );
  const row = result.rows[0];
  if (!row?.live) return null;
  return { nonce: row.nonce, codeVerifier: row.code_verifier };
}

export async function recordSignIn(
  db: Db,
  workspaceId: string,
  identity: SignedInIdentity,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO hosted_users (id, workspace_id, issuer, subject, email, name, role)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (workspace_id, issuer, subject) DO UPDATE
       SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, signed_in_at = now()
     RETURNING id`,
    [
      newId(),
      workspaceId,
      identity.issuer,
      identity.subject,
      identity.email,
      identity.name,
      identity.role,
    ],
  );
  return result.rows[0]!.id;
}

export async function createSession(db: Db, userId: string, tokenHash: string): Promise<void> {
  await db.query(`DELETE FROM hosted_sessions WHERE expires_at <= now()`);
  await db.query(
    `INSERT INTO hosted_sessions (id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [newId(), userId, tokenHash, SESSION_MAX_SECONDS],
  );
}

export async function sessionUser(
  db: Db,
  workspaceId: string,
  tokenHash: string,
): Promise<HostedUser | null> {
  const result = await db.query<HostedUser>(
    `UPDATE hosted_sessions s SET last_seen_at = now()
     FROM hosted_users u
     WHERE s.token_hash = $1 AND u.id = s.user_id AND u.workspace_id = $2
       AND s.expires_at > now()
       AND s.last_seen_at > now() - make_interval(secs => $3)
     RETURNING u.id, u.email, u.name, u.role`,
    [tokenHash, workspaceId, SESSION_IDLE_SECONDS],
  );
  return result.rows[0] ?? null;
}

export async function endSession(db: Db, tokenHash: string): Promise<void> {
  await db.query(`DELETE FROM hosted_sessions WHERE token_hash = $1`, [tokenHash]);
}
