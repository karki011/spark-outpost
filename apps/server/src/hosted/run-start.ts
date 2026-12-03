import { UNTITLED_CONVERSATION, type StartHostedRunRequest } from '@spark-outpost/contracts';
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
import { auditHosted } from './run-audit.ts';
import { HOSTED_CLAUDE_SECRET } from './claude-account.ts';
import { repositoryProject, type CloneRepository } from './repo-projects.ts';
import type { HostedRunSettings } from './run-settings.ts';

export const HOSTED_RUN_SOURCE = 'hosted';
const HOSTED_PROVIDER = 'claude';
const HOSTED_LEVEL = 'hands-off';

export interface HostedRunDeps {
  db: Db;
  workspaceId: string;
  hostedMode: boolean;
  settings: HostedRunSettings;
  secrets: Pick<SecretStore, 'get'>;
  cloneRoot: string;
  cloneRepository?: CloneRepository | undefined;
  fixedRunProvider?: string | undefined;
}

export const NO_AGENT_ACCOUNT =
  'This Spark has no separate account for agents, so it can’t start runs. Use the image in infra/hosted.';

export async function startUnavailable(deps: HostedRunDeps): Promise<string | null> {
  if (!deps.hostedMode || deps.settings.testAgent) return null;
  if (!deps.settings.agent) return NO_AGENT_ACCOUNT;
  const key = await deps.secrets.get(HOSTED_CLAUDE_SECRET).catch(() => null);
  return key ? null : 'This Spark has no Claude key yet. Ask the person who runs it to add one.';
}

async function ensureClaudeConnection(db: Db, workspaceId: string): Promise<void> {
  if (await activeConnection(db, workspaceId, HOSTED_PROVIDER)) return;
  await saveConnection(db, workspaceId, HOSTED_PROVIDER, {
    method: 'cli',
    detail: 'Claude Code on this server',
    summary: 'Claude Code on this server',
    models: [],
  });
}

async function claimChat(
  client: DbClient,
  deps: HostedRunDeps,
  actor: RunActor,
  request: StartHostedRunRequest,
  projectId: string | null,
): Promise<boolean> {
  const fresh = await client.query(
    `INSERT INTO conversations (id, workspace_id, title) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [request.id, deps.workspaceId, UNTITLED_CONVERSATION],
  );
  if (!fresh.rows[0]) {
    const { rows } = await client.query<{ owner: string | null }>(
      `SELECT o.user_id AS owner FROM conversations c
       LEFT JOIN hosted_chat_owners o ON o.conversation_id = c.id
       WHERE c.id = $1 FOR UPDATE OF c`,
      [request.id],
    );
    if (rows[0]?.owner !== ownerIdOf(actor)) {
      throw new HostedRunConflictError('That run id is taken.');
    }
    return false;
  }
  await createConversation(client, deps.workspaceId, request.id, {
    ...(projectId ? { projectIds: [projectId] } : {}),
  });
  if (deps.hostedMode) {
    await client.query(`UPDATE conversations SET provider = $2, overrides = $3 WHERE id = $1`, [
      request.id,
      HOSTED_PROVIDER,
      JSON.stringify({ [HOSTED_PROVIDER]: { level: HOSTED_LEVEL } }),
    ]);
  }
  const owner = ownerIdOf(actor);
  if (owner) {
    await client.query(
      `INSERT INTO hosted_chat_owners (conversation_id, user_id, repository) VALUES ($1, $2, $3)`,
      [request.id, owner, request.repositoryId],
    );
  }
  return true;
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
  if (deps.hostedMode) await ensureClaudeConnection(deps.db, deps.workspaceId);
  const projectId = repository ? await repositoryProject(deps, repository) : null;
  const created = await withTransaction(deps.db, (client) =>
    claimChat(client, deps, actor, request, projectId),
  );
  const target = await resolveRunTarget(deps, request.id);
  const sent = await sendUserMessage(
    deps.db,
    request.id,
    { id: request.messageId, content: request.task, source: HOSTED_RUN_SOURCE },
    target,
    deps.workspaceId,
  );
  if (created) {
    await auditHosted(deps.db, sent.run.id, actor, {
      action: 'hosted_start',
      repository: repository?.id ?? null,
    });
  }
  return request.id;
}

export async function sendHostedMessage(
  deps: HostedRunDeps,
  actor: RunActor,
  conversationId: string,
  messageId: string,
  text: string,
): Promise<void> {
  const target = await resolveRunTarget(deps, conversationId);
  const seen = await deps.db.query('SELECT 1 FROM messages WHERE id = $1', [messageId]);
  const sent = await sendUserMessage(
    deps.db,
    conversationId,
    { id: messageId, content: text, source: HOSTED_RUN_SOURCE },
    target,
    deps.workspaceId,
  );
  if (seen.rowCount === 0) {
    await auditHosted(deps.db, sent.run.id, actor, { action: 'hosted_message' });
  }
}
