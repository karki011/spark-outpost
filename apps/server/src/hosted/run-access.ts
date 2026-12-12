import type { Response } from 'express';
import type { Queryable } from '../persistence/db.ts';
import { LISTED_CHAT } from '../persistence/conversation-search.ts';
import { SparkRunNotFoundError } from '../spark-run/listed-chat.ts';
import type { AgentGrant } from './agent-tokens/store.ts';
import { hostedAgentGrantOf, hostedUserOf } from './guard.ts';
import type { HostedUser } from './store.ts';

export type RunActor =
  | { kind: 'hosted'; user: HostedUser }
  | { kind: 'agent'; user: HostedUser; grant: AgentGrant }
  | { kind: 'local' };

export class HostedRunForbiddenError extends Error {}
export class HostedRunConflictError extends Error {}
export class HostedRunUnavailableError extends Error {}

export interface ChatAccess {
  id: string;
  title: string;
  owner: string | null;
  canAct: boolean;
  startedByYou: boolean;
  ownerId: string | null;
  viewerId: string | null;
}

export function runActor(res: Response, hostedMode: boolean): RunActor {
  if (!hostedMode) return { kind: 'local' };
  const user = hostedUserOf(res);
  if (!user) throw new HostedRunForbiddenError('Sign in first.');
  const grant = hostedAgentGrantOf(res);
  return grant ? { kind: 'agent', user, grant } : { kind: 'hosted', user };
}

export function actsAsAdmin(actor: RunActor): boolean {
  if (actor.kind === 'agent') return false;
  return actor.kind === 'local' || actor.user.role === 'admin';
}

export function ownerIdOf(actor: RunActor): string | null {
  return actor.kind === 'local' ? null : actor.user.id;
}

export async function chatAccess(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  actor: RunActor,
): Promise<ChatAccess> {
  const { rows } = await db.query<{
    title: string;
    owner_id: string | null;
    owner_name: string | null;
    owner_email: string | null;
  }>(
    `SELECT c.title, o.user_id AS owner_id, u.name AS owner_name, u.email AS owner_email
     FROM conversations c
     LEFT JOIN hosted_chat_owners o ON o.conversation_id = c.id
     LEFT JOIN hosted_users u ON u.id = o.user_id
     WHERE ${LISTED_CHAT} AND c.id = $2 AND c.session_type = 'chat'`,
    [workspaceId, conversationId],
  );
  const row = rows[0];
  if (!row) throw new SparkRunNotFoundError('Run not found.');
  const ownsIt = row.owner_id !== null && row.owner_id === ownerIdOf(actor);
  return {
    id: conversationId,
    title: row.title,
    owner: row.owner_name ?? row.owner_email,
    canAct: actsAsAdmin(actor) || ownsIt,
    startedByYou: ownsIt || actor.kind === 'local',
    ownerId: row.owner_id,
    viewerId: ownerIdOf(actor),
  };
}

export async function chatToActOn(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  actor: RunActor,
): Promise<ChatAccess> {
  const access = await chatAccess(db, workspaceId, conversationId, actor);
  if (!access.canAct) {
    throw new HostedRunForbiddenError('Only the person who started this run can change it.');
  }
  return access;
}
