import { AGENT_TOKEN_PREFIX, type AgentScope, type AgentToken } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { newSecret, secretHash } from '../../remote/session.ts';
import type { HostedRole, HostedUser } from '../store.ts';

const DAY_SECONDS = 24 * 60 * 60;

export interface AgentGrant {
  tokenId: string;
  repositories: readonly string[];
  scopes: readonly AgentScope[];
  pullRequests: boolean;
}

export interface AgentBearer {
  user: HostedUser;
  grant: AgentGrant;
}

export interface NewAgentToken {
  name: string;
  repositories: readonly string[];
  scopes: readonly AgentScope[];
  pullRequests: boolean;
  days: number;
}

interface TokenRow {
  id: string;
  name: string;
  repositories: string[];
  scopes: AgentScope[];
  pull_requests: boolean;
  user_id: string;
  owner: string | null;
  created_at: Date;
  last_used_at: Date | null;
  expires_at: Date;
}

const TOKEN_COLUMNS = `t.id, t.name, t.repositories, t.scopes, t.pull_requests, t.user_id,
  COALESCE(u.name, u.email) AS owner, t.created_at, t.last_used_at, t.expires_at`;

export function newAgentToken(): string {
  return `${AGENT_TOKEN_PREFIX}${newSecret()}`;
}

function tokenOf(row: TokenRow, viewerId: string): AgentToken {
  return {
    id: row.id,
    name: row.name,
    repositories: row.repositories,
    scopes: row.scopes,
    pullRequests: row.pull_requests,
    owner: row.owner,
    yours: row.user_id === viewerId,
    createdAt: row.created_at.toISOString(),
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
    expiresAt: row.expires_at.toISOString(),
  };
}

async function pruneExpired(db: Queryable): Promise<void> {
  await db.query(`DELETE FROM hosted_agent_tokens WHERE expires_at <= now()`);
}

export async function createAgentToken(
  db: Queryable,
  user: HostedUser,
  secret: string,
  request: NewAgentToken,
): Promise<AgentToken> {
  await pruneExpired(db);
  const id = newId();
  await db.query(
    `INSERT INTO hosted_agent_tokens
       (id, user_id, name, token_hash, repositories, scopes, pull_requests, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))`,
    [
      id,
      user.id,
      request.name,
      secretHash(secret),
      request.repositories,
      request.scopes,
      request.pullRequests,
      request.days * DAY_SECONDS,
    ],
  );
  const created = await agentTokenById(db, id, user);
  if (!created) throw new Error('The new agent token was not stored.');
  return created;
}

async function agentTokenById(
  db: Queryable,
  id: string,
  viewer: HostedUser,
): Promise<AgentToken | null> {
  const { rows } = await db.query<TokenRow>(
    `SELECT ${TOKEN_COLUMNS} FROM hosted_agent_tokens t JOIN hosted_users u ON u.id = t.user_id
     WHERE t.id = $1`,
    [id],
  );
  return rows[0] ? tokenOf(rows[0], viewer.id) : null;
}

export async function listAgentTokens(
  db: Queryable,
  workspaceId: string,
  viewer: HostedUser,
): Promise<AgentToken[]> {
  await pruneExpired(db);
  const { rows } = await db.query<TokenRow>(
    `SELECT ${TOKEN_COLUMNS} FROM hosted_agent_tokens t JOIN hosted_users u ON u.id = t.user_id
     WHERE u.workspace_id = $1 AND ($2::boolean OR t.user_id = $3)
     ORDER BY t.created_at DESC`,
    [workspaceId, viewer.role === 'admin', viewer.id],
  );
  return rows.map((row) => tokenOf(row, viewer.id));
}

export async function revokeAgentToken(
  db: Queryable,
  workspaceId: string,
  viewer: HostedUser,
  id: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `DELETE FROM hosted_agent_tokens t USING hosted_users u
     WHERE t.id = $1 AND u.id = t.user_id AND u.workspace_id = $2
       AND ($3::boolean OR t.user_id = $4)`,
    [id, workspaceId, viewer.role === 'admin', viewer.id],
  );
  return rowCount === 1;
}

export async function endUserAgentTokens(db: Queryable, userId: string): Promise<void> {
  await db.query(`DELETE FROM hosted_agent_tokens WHERE user_id = $1`, [userId]);
}

export async function agentBearer(
  db: Queryable,
  workspaceId: string,
  token: string,
): Promise<AgentBearer | null> {
  const { rows } = await db.query<{
    token_id: string;
    repositories: string[];
    scopes: AgentScope[];
    pull_requests: boolean;
    id: string;
    email: string;
    name: string | null;
    role: HostedRole;
  }>(
    `UPDATE hosted_agent_tokens t SET last_used_at = now()
     FROM hosted_users u
     WHERE t.token_hash = $1 AND u.id = t.user_id AND u.workspace_id = $2 AND t.expires_at > now()
     RETURNING t.id AS token_id, t.repositories, t.scopes, t.pull_requests,
       u.id, u.email, u.name, u.role`,
    [secretHash(token), workspaceId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    user: { id: row.id, email: row.email, name: row.name, role: row.role },
    grant: {
      tokenId: row.token_id,
      repositories: row.repositories,
      scopes: row.scopes,
      pullRequests: row.pull_requests,
    },
  };
}
