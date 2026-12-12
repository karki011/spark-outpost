import { createHash } from 'node:crypto';
import {
  AGENT_SUMMARY_MAX,
  type AgentFollowUpRequest,
  type AgentRunView,
  type AgentScope,
  type HostedAgentChoice,
  type StartAgentRunRequest,
} from '@spark-outpost/contracts';
import { BadRequestError } from '../../api/validation.ts';
import type { Db, Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { SparkRunNotFoundError } from '../../spark-run/listed-chat.ts';
import type { AgentGrant } from '../agent-tokens/store.ts';
import { chatAccess, HostedRunForbiddenError, type ChatAccess } from '../run-access.ts';
import { stopHostedRun } from '../run-actions.ts';
import {
  agentChoices,
  sendHostedMessage,
  startHostedRun,
  type HostedRunDeps,
} from '../run-start.ts';
import { hostedRunView } from '../run-view.ts';
import type { HostedRepository } from '../run-settings.ts';
import type { HostedUser } from '../store.ts';
import { callbackUrlOf } from './callback-address.ts';
import { saveCallback, wakeCallback } from './callback-store.ts';

export interface AgentActor {
  kind: 'agent';
  user: HostedUser;
  grant: AgentGrant;
}

export interface AgentRunDeps extends HostedRunDeps {
  publicHost: string | null;
}

const SCOPE_WORDS: Record<AgentScope, string> = {
  'run:create': 'start runs',
  'run:read': 'read runs',
  'run:followup': 'send follow-ups or stop runs',
};

export function requireScope(actor: AgentActor, scope: AgentScope): void {
  if (!actor.grant.scopes.includes(scope)) {
    throw new HostedRunForbiddenError(`This agent token can’t ${SCOPE_WORDS[scope]}.`);
  }
}

function derivedId(requestId: string, part: string): string {
  const hex = createHash('sha256')
    .update(`${requestId.toLowerCase()}:${part.toLowerCase()}`)
    .digest('hex');
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function grantedRepositories(
  deps: Pick<HostedRunDeps, 'settings'>,
  actor: AgentActor,
): HostedRepository[] {
  const granted = new Set(actor.grant.repositories);
  return deps.settings.repositories.filter((repository) => granted.has(repository.id));
}

function repositoryFor(deps: HostedRunDeps, actor: AgentActor, repo: string): HostedRepository {
  const wanted = repo
    .trim()
    .replace(/\.git$/, '')
    .toLowerCase();
  const match = grantedRepositories(deps, actor).find(
    (repository) =>
      repository.id.toLowerCase() === wanted || repository.name.toLowerCase() === wanted,
  );
  if (!match) throw new BadRequestError('This agent token can’t use that repository.');
  return match;
}

export async function startAgentRun(
  deps: AgentRunDeps,
  actor: AgentActor,
  request: StartAgentRunRequest,
): Promise<string> {
  requireScope(actor, 'run:create');
  const repository = repositoryFor(deps, actor, request.repo);
  if (request.publish === 'pr' && !actor.grant.pullRequests) {
    throw new HostedRunForbiddenError('This agent token can’t open pull requests.');
  }
  if (request.callbackUrl) requireScope(actor, 'run:read');
  const callback = request.callbackUrl ? callbackUrlOf(request.callbackUrl, deps.publicHost) : null;
  const requestId = request.requestId?.toLowerCase();
  const id = requestId ?? newId();
  const messageId = requestId ? derivedId(requestId, 'task') : newId();
  await startHostedRun(deps, actor, {
    id,
    messageId,
    task: request.task,
    repositoryId: repository.id,
    publish: request.publish === 'pr' ? 'pull_request' : 'keep',
    ...(request.provider ? { agent: request.provider } : {}),
    ...(request.model ? { model: request.model } : {}),
    ...(request.baseBranch ? { baseBranch: request.baseBranch } : {}),
  });
  if (callback) await saveCallback(deps.db, id, actor.grant.tokenId, callback.toString());
  return id;
}

export async function agentChat(
  db: Queryable,
  workspaceId: string,
  actor: AgentActor,
  runId: string,
): Promise<ChatAccess> {
  const id = runId.toLowerCase();
  const { rows } = await db.query<{ repository: string | null }>(
    `SELECT repository FROM hosted_chat_owners
     WHERE conversation_id = $1 AND agent_token_id = $2 AND user_id = $3`,
    [id, actor.grant.tokenId, actor.user.id],
  );
  const repository = rows[0]?.repository;
  if (!repository || !actor.grant.repositories.includes(repository)) {
    throw new SparkRunNotFoundError('Run not found.');
  }
  return chatAccess(db, workspaceId, id, actor);
}

async function summaryOf(db: Queryable, chatId: string): Promise<string | null> {
  const { rows } = await db.query<{ content: string }>(
    `SELECT content FROM messages
     WHERE conversation_id = $1 AND role = 'assistant' AND btrim(content) <> ''
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [chatId],
  );
  const text = rows[0]?.content ?? null;
  return text === null ? null : text.slice(0, AGENT_SUMMARY_MAX);
}

export async function agentRunView(db: Db, chat: ChatAccess): Promise<AgentRunView> {
  const view = await hostedRunView(db, chat);
  return {
    runId: view.id,
    status: view.status,
    working: view.working,
    pendingCards: view.cards.map((card) => ({ id: card.id, title: card.title })),
    branch: view.branch,
    prUrl: view.pull?.url ?? null,
    prState: view.pull?.state ?? null,
    publish: view.publish,
    summary: await summaryOf(db, chat.id),
  };
}

export async function readAgentRun(
  deps: AgentRunDeps,
  actor: AgentActor,
  runId: string,
): Promise<AgentRunView> {
  requireScope(actor, 'run:read');
  return agentRunView(deps.db, await agentChat(deps.db, deps.workspaceId, actor, runId));
}

export async function followUpAgentRun(
  deps: AgentRunDeps,
  actor: AgentActor,
  runId: string,
  request: AgentFollowUpRequest,
): Promise<void> {
  requireScope(actor, 'run:followup');
  const chat = await agentChat(deps.db, deps.workspaceId, actor, runId);
  const messageId = request.requestId ? derivedId(request.requestId, runId) : newId();
  await sendHostedMessage(deps, actor, chat.id, messageId, request.text);
  await wakeCallback(deps.db, chat.id);
}

export async function stopAgentRun(
  deps: AgentRunDeps,
  actor: AgentActor,
  runId: string,
): Promise<'stopped' | 'stopping'> {
  requireScope(actor, 'run:followup');
  const chat = await agentChat(deps.db, deps.workspaceId, actor, runId);
  return stopHostedRun(deps.db, chat, actor);
}

export interface AgentRepositories {
  repositories: { id: string; name: string }[];
  agents: HostedAgentChoice[];
  pullRequests: boolean;
  scopes: AgentScope[];
}

export async function agentRepositories(
  deps: AgentRunDeps,
  actor: AgentActor,
): Promise<AgentRepositories> {
  return {
    repositories: grantedRepositories(deps, actor).map(({ id, name }) => ({ id, name })),
    agents: await agentChoices(deps),
    pullRequests: actor.grant.pullRequests,
    scopes: [...actor.grant.scopes],
  };
}
