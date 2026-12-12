import {
  UNTITLED_CONVERSATION,
  type HostedAgentChoice,
  type HostedProviderId,
  type StartHostedRunRequest,
} from '@spark-outpost/contracts';
import { resolveRunTarget } from '../api/run-target.ts';
import { BadRequestError } from '../api/validation.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { createConversation, sendUserMessage } from '../persistence/conversations.ts';
import { activeConnection, saveConnection } from '../persistence/setup.ts';
import type { SecretStore } from '../setup/secrets.ts';
import {
  HostedRunConflictError,
  HostedRunUnavailableError,
  ownerIdOf,
  type RunActor,
} from './run-access.ts';
import { auditHostedOnce } from './run-audit.ts';
import { NO_HOSTED_KEY, isHostedProvider } from './claude-account.ts';
import {
  HOSTED_PROVIDERS,
  agentChoice,
  hasKey,
  keyedProviders,
  offersModel,
  pinnedModel,
} from './providers.ts';
import { repositoryProject, requireBranch, type CloneRepository } from './repo-projects.ts';
import type { HostedRunSettings } from './run-settings.ts';

export const HOSTED_RUN_SOURCE = 'hosted';
export const HOSTED_AGENT_RUN_SOURCE = 'hosted_agent';
const DEFAULT_PROVIDER: HostedProviderId = 'claude';
const HOSTED_LEVEL = 'hands-off';
const HOSTED_MODES: Partial<Record<HostedProviderId, string>> = { zai: 'acceptEdits' };

export interface HostedRunDeps {
  db: Db;
  workspaceId: string;
  hostedMode: boolean;
  settings: HostedRunSettings;
  secrets: Pick<SecretStore, 'get'>;
  cloneRoot: string;
  cloneRepository?: CloneRepository | undefined;
  cloneDeadlineMs?: number | undefined;
  fixedRunProvider?: string | undefined;
}

export const NO_AGENT_ACCOUNT =
  'This Spark has no separate account for agents, so it can’t start runs. Use the image in infra/hosted.';

export const NO_PROVIDER_KEY =
  'This Spark has no AI provider key yet. Ask an admin to add one in AI providers.';

function keysNeeded(deps: HostedRunDeps): boolean {
  return deps.hostedMode && !deps.settings.testAgent;
}

async function offeredProviders(deps: HostedRunDeps): Promise<HostedProviderId[]> {
  return keysNeeded(deps) ? keyedProviders(deps.secrets) : [...HOSTED_PROVIDERS];
}

export async function startUnavailable(deps: HostedRunDeps): Promise<string | null> {
  if (!keysNeeded(deps)) return null;
  if (!deps.settings.agent) return NO_AGENT_ACCOUNT;
  return (await keyedProviders(deps.secrets)).length > 0 ? null : NO_PROVIDER_KEY;
}

export async function agentChoices(deps: HostedRunDeps): Promise<HostedAgentChoice[]> {
  return (await offeredProviders(deps)).map(agentChoice);
}

async function chosenProvider(
  deps: HostedRunDeps,
  agent: HostedProviderId | undefined,
): Promise<HostedProviderId> {
  if (agent) {
    if (keysNeeded(deps) && !(await hasKey(deps.secrets, agent))) {
      throw new HostedRunUnavailableError(NO_HOSTED_KEY[agent]);
    }
    return agent;
  }
  const offered = await offeredProviders(deps);
  if (offered.includes(DEFAULT_PROVIDER)) return DEFAULT_PROVIDER;
  const first = offered[0];
  if (first) return first;
  if (keysNeeded(deps)) throw new HostedRunUnavailableError(NO_PROVIDER_KEY);
  return DEFAULT_PROVIDER;
}

async function ensureConnection(
  db: Db,
  workspaceId: string,
  provider: HostedProviderId,
): Promise<void> {
  if (await activeConnection(db, workspaceId, provider)) return;
  const summary = `${agentChoice(provider).name} on this server`;
  await saveConnection(db, workspaceId, provider, {
    method: provider === 'claude' ? 'cli' : 'api_key',
    detail: summary,
    summary,
    models: [],
  });
}

function sourceOf(actor: RunActor): 'hosted' | 'hosted_agent' {
  return actor.kind === 'agent' ? HOSTED_AGENT_RUN_SOURCE : HOSTED_RUN_SOURCE;
}

interface RunAgent {
  provider: HostedProviderId;
  model: string | null;
}

async function claimChat(
  client: DbClient,
  deps: HostedRunDeps,
  actor: RunActor,
  request: StartHostedRunRequest,
  projectId: string | null,
  agent: RunAgent,
): Promise<void> {
  const fresh = await client.query(
    `INSERT INTO conversations (id, workspace_id, title) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [request.id, deps.workspaceId, UNTITLED_CONVERSATION],
  );
  if (!fresh.rows[0]) {
    const { rows } = await client.query<{ owner: string | null; token: string | null }>(
      `SELECT o.user_id AS owner, o.agent_token_id AS token FROM conversations c
       LEFT JOIN hosted_chat_owners o ON o.conversation_id = c.id
       WHERE c.id = $1 FOR UPDATE OF c`,
      [request.id],
    );
    const token = actor.kind === 'agent' ? actor.grant.tokenId : null;
    if (rows[0]?.owner !== ownerIdOf(actor) || (rows[0]?.token ?? null) !== token) {
      throw new HostedRunConflictError('That run id is taken.');
    }
    return;
  }
  await createConversation(client, deps.workspaceId, request.id, {
    ...(projectId ? { projectIds: [projectId] } : {}),
  });
  if (projectId && request.baseBranch) {
    await client.query('UPDATE conversations SET work_branch = $2 WHERE id = $1', [
      request.id,
      request.baseBranch,
    ]);
  }
  if (deps.hostedMode) {
    const mode = HOSTED_MODES[agent.provider];
    const choices = {
      level: HOSTED_LEVEL,
      ...(agent.model ? { model: agent.model } : {}),
      ...(mode ? { agentMode: mode } : {}),
    };
    await client.query(`UPDATE conversations SET provider = $2, overrides = $3 WHERE id = $1`, [
      request.id,
      agent.provider,
      JSON.stringify({ [agent.provider]: choices }),
    ]);
  }
  const owner = ownerIdOf(actor);
  if (owner) {
    await client.query(
      `INSERT INTO hosted_chat_owners (conversation_id, user_id, repository, publish, agent_token_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        request.id,
        owner,
        request.repositoryId,
        request.repositoryId ? request.publish : 'keep',
        actor.kind === 'agent' ? actor.grant.tokenId : null,
      ],
    );
  }
}

export async function startHostedRun(
  deps: HostedRunDeps,
  actor: RunActor,
  request: StartHostedRunRequest,
): Promise<string> {
  const unavailable = await startUnavailable(deps);
  if (unavailable) throw new HostedRunUnavailableError(unavailable);
  const repository = request.repositoryId
    ? deps.settings.repositories.find((candidate) => candidate.id === request.repositoryId)
    : null;
  if (repository === undefined) throw new BadRequestError('Pick one of this Spark’s repositories.');
  if (request.baseBranch && !repository) {
    throw new BadRequestError('Pick a repository to choose its branch.');
  }
  const provider = await chosenProvider(deps, request.agent);
  if (!offersModel(provider, request.model)) {
    throw new BadRequestError('Pick one of this agent’s models.');
  }
  const agent = { provider, model: pinnedModel(provider, request.model) };
  if (deps.hostedMode) await ensureConnection(deps.db, deps.workspaceId, provider);
  const project = repository ? await repositoryProject(deps, repository) : null;
  if (project && repository && request.baseBranch) {
    await requireBranch(project, repository, request.baseBranch);
  }
  const projectId = project?.projectId ?? null;
  await withTransaction(deps.db, (client) =>
    claimChat(client, deps, actor, request, projectId, agent),
  );
  const target = await resolveRunTarget(deps, request.id);
  const sent = await sendUserMessage(
    deps.db,
    request.id,
    { id: request.messageId, content: request.task, source: sourceOf(actor) },
    target,
    deps.workspaceId,
  );
  await auditHostedOnce(deps.db, sent.run.id, actor, {
    action: 'hosted_start',
    repository: repository?.id ?? null,
  });
  return request.id;
}

export async function sendHostedMessage(
  deps: HostedRunDeps,
  actor: RunActor,
  conversationId: string,
  messageId: string,
  text: string,
): Promise<void> {
  await refuseWithoutKey(deps, conversationId);
  const target = await resolveRunTarget(deps, conversationId);
  const sent = await sendUserMessage(
    deps.db,
    conversationId,
    { id: messageId, content: text, source: sourceOf(actor) },
    target,
    deps.workspaceId,
  );
  await auditHostedOnce(deps.db, sent.run.id, actor, { action: 'hosted_message' });
}

async function refuseWithoutKey(deps: HostedRunDeps, conversationId: string): Promise<void> {
  if (!keysNeeded(deps)) return;
  const { rows } = await deps.db.query<{ provider: string | null }>(
    'SELECT provider FROM conversations WHERE id = $1',
    [conversationId],
  );
  const provider = rows[0]?.provider;
  if (!provider || !isHostedProvider(provider)) return;
  if (!(await hasKey(deps.secrets, provider))) {
    throw new HostedRunUnavailableError(NO_HOSTED_KEY[provider]);
  }
}
