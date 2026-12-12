import type { Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';

export type HostedRole = 'admin' | 'member';

export interface HostedUser {
  id: string;
  email: string | null;
  name: string | null;
  role: HostedRole;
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

export async function endUserSessions(db: Db, userId: string): Promise<void> {
  await db.query(`DELETE FROM hosted_sessions WHERE user_id = $1`, [userId]);
}

export async function changeRole(db: Db, userId: string, role: HostedRole): Promise<void> {
  await db.query(`UPDATE hosted_users SET role = $2 WHERE id = $1`, [userId, role]);
}

export async function hostedUserById(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<HostedUser | null> {
  const result = await db.query<HostedUser>(
    `SELECT id, email, name, role FROM hosted_users WHERE id = $1 AND workspace_id = $2`,
    [userId, workspaceId],
  );
  return result.rows[0] ?? null;
}

export async function usersWithSessions(db: Db, workspaceId: string): Promise<HostedUser[]> {
  const result = await db.query<HostedUser>(
    `SELECT u.id, u.email, u.name, u.role FROM hosted_users u
     WHERE u.workspace_id = $1
       AND (EXISTS (SELECT 1 FROM hosted_sessions s WHERE s.user_id = u.id)
         OR EXISTS (SELECT 1 FROM hosted_app_tokens t WHERE t.user_id = u.id)
         OR EXISTS (SELECT 1 FROM hosted_agent_tokens a WHERE a.user_id = u.id))`,
    [workspaceId],
  );
  return result.rows;
}
