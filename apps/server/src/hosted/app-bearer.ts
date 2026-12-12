import { AGENT_TOKEN_PREFIX } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { secretHash } from '../remote/session.ts';
import { appTokenUser } from './app-sign-in-store.ts';
import { agentBearer, type AgentBearer } from './agent-tokens/store.ts';
import { withCurrentRole } from './session-roles.ts';
import type { HostedSettings } from './settings.ts';
import type { HostedUser } from './store.ts';

export type BearerHeader =
  | { kind: 'none' }
  | { kind: 'bad' }
  | { kind: 'token'; token: string }
  | { kind: 'agent'; token: string };

const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;
const AGENT_BEARER = new RegExp(`^Bearer (${AGENT_TOKEN_PREFIX}[A-Za-z0-9_-]{43})$`);

export function bearerOf(header: string | undefined): BearerHeader {
  if (header === undefined) return { kind: 'none' };
  const agent = AGENT_BEARER.exec(header);
  if (agent) return { kind: 'agent', token: agent[1]! };
  const match = BEARER.exec(header);
  return match ? { kind: 'token', token: match[1]! } : { kind: 'bad' };
}

export async function bearerUser(
  db: Db,
  workspaceId: string,
  token: string,
  settings: Pick<HostedSettings, 'adminEmails' | 'allowedEmails'>,
): Promise<HostedUser | null> {
  const stored = await appTokenUser(db, workspaceId, secretHash(token));
  return stored ? withCurrentRole(db, stored, settings) : null;
}

export async function agentBearerUser(
  db: Db,
  workspaceId: string,
  token: string,
  settings: Pick<HostedSettings, 'adminEmails' | 'allowedEmails'>,
): Promise<AgentBearer | null> {
  const stored = await agentBearer(db, workspaceId, token);
  if (!stored) return null;
  const user = await withCurrentRole(db, stored.user, settings);
  return user ? { user, grant: stored.grant } : null;
}
