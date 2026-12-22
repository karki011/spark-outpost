import {
  CUSTOM_AGENT_NAME_MAX,
  type AgentInstallTest,
  type CustomAgent,
  type CustomAgentDefaults,
  type CustomAgentProbe,
} from '@spark-outpost/contracts';
import { installPlanSchema, type InstallPlan } from '../custom-agents/install/plan-schema.ts';
import { findCustomAgent, listCustomAgents } from './custom-agents.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { newId } from './ids.ts';

export interface RegistryInstalledAgent {
  agent: CustomAgent;
  plan: InstallPlan;
  signingTeam: string | null;
  checkedAt: string | null;
}

export async function listRegistryAgents(
  db: Queryable,
  workspaceId: string,
): Promise<RegistryInstalledAgent[]> {
  const [agents, { rows }] = await Promise.all([
    listCustomAgents(db, workspaceId),
    db.query<{
      id: string;
      install_plan: unknown;
      signing_team: string | null;
      registry_checked_at: Date | null;
    }>(
      `SELECT id, install_plan, signing_team, registry_checked_at FROM custom_agents
       WHERE workspace_id = $1 AND source = 'registry'`,
      [workspaceId],
    ),
  ]);
  const details = new Map(rows.map((row) => [row.id, row]));
  return agents.flatMap((agent) => {
    const row = details.get(agent.id);
    const plan = installPlanSchema.safeParse(row?.install_plan);
    if (!row || !plan.success) return [];
    return [
      {
        agent,
        plan: plan.data,
        signingTeam: row.signing_team,
        checkedAt: row.registry_checked_at?.toISOString() ?? null,
      },
    ];
  });
}

export interface InstallCommit {
  command: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  secretEnvKeys: readonly string[];
  installFolder: string | null;
  signingTeam: string | null;
  probe: CustomAgentProbe | null;
  defaults: CustomAgentDefaults | null;
  test: AgentInstallTest;
}

interface CommitRow {
  workspace_id: string;
  agent_id: string | null;
  plan: unknown;
  icon: Buffer | null;
}

export function commitAgentInstall(
  db: Db,
  installId: string,
  commit: InstallCommit,
): Promise<CustomAgent | null> {
  return withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM custom_agents
       WHERE id = (SELECT agent_id FROM agent_installs WHERE id = $1) FOR UPDATE`,
      [installId],
    );
    const { rows } = await client.query<CommitRow>(
      `SELECT workspace_id, agent_id, plan, icon FROM agent_installs
       WHERE id = $1 AND state = 'testing' FOR UPDATE`,
      [installId],
    );
    const row = rows[0];
    if (!row) return null;
    const plan = installPlanSchema.parse(row.plan);
    const agentId = row.agent_id ?? newId();
    if (!row.agent_id) {
      await client.query(
        `INSERT INTO custom_agents (id, workspace_id, name, source, registry_id, command)
         VALUES ($1, $2, $3, 'registry', $4, $5)`,
        [
          agentId,
          row.workspace_id,
          plan.name.slice(0, CUSTOM_AGENT_NAME_MAX),
          plan.registryId,
          commit.command,
        ],
      );
    }
    await client.query(
      `UPDATE custom_agents SET version = $2, sha256 = $3, command = $4, args = $5, env = $6,
         secret_env_keys = $7, install_folder = $8, signing_team = $9, probe = COALESCE($10, probe),
         install_plan = $11, icon = COALESCE($12, icon), registry_checked_at = COALESCE(registry_checked_at, now()),
         update_available = CASE WHEN update_available = $2 THEN NULL ELSE update_available END,
         updated_at = now()
       WHERE id = $1`,
      [
        agentId,
        plan.version,
        plan.method === 'download' ? plan.sha256 : null,
        commit.command,
        [...commit.args],
        JSON.stringify(commit.env),
        [...commit.secretEnvKeys],
        commit.installFolder,
        commit.signingTeam,
        commit.probe ? JSON.stringify(commit.probe) : null,
        JSON.stringify(plan),
        row.icon,
      ],
    );
    if (commit.defaults) {
      await client.query(
        `UPDATE custom_agents SET default_model = $2, default_mode = $3, default_effort = $4
         WHERE id = $1`,
        [agentId, commit.defaults.model, commit.defaults.mode, commit.defaults.effort],
      );
    }
    if (plan.method === 'download') {
      await client.query(
        `INSERT INTO agent_version_pins (workspace_id, registry_id, version, platform, sha256)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [row.workspace_id, plan.registryId, plan.version, plan.platform, plan.sha256],
      );
    }
    await client.query(
      `UPDATE agent_installs SET state = 'done', agent_id = $2, test = $3, finished_at = now()
       WHERE id = $1`,
      [installId, agentId, JSON.stringify(commit.test)],
    );
    return findCustomAgent(client, agentId);
  });
}

export interface VersionPin {
  registryId: string;
  version: string;
  platform: string;
  sha256: string;
}

export async function listVersionPins(db: Queryable, workspaceId: string): Promise<VersionPin[]> {
  const { rows } = await db.query<VersionPin>(
    `SELECT registry_id AS "registryId", version, platform, sha256 FROM agent_version_pins
     WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows;
}

export async function saveUpdateCheck(
  db: Queryable,
  workspaceId: string,
  agentId: string,
  installedVersion: string,
  updateAvailable: string | null,
  checkedAt: Date,
): Promise<void> {
  await db.query(
    `UPDATE custom_agents SET update_available = $4, registry_checked_at = $5
     WHERE workspace_id = $1 AND id = $2 AND source = 'registry' AND version = $3`,
    [workspaceId, agentId, installedVersion, updateAvailable, checkedAt],
  );
}

export async function customAgentIcon(
  db: Queryable,
  workspaceId: string,
  agentId: string,
): Promise<Buffer | null> {
  const { rows } = await db.query<{ icon: Buffer | null }>(
    'SELECT icon FROM custom_agents WHERE workspace_id = $1 AND id = $2',
    [workspaceId, agentId],
  );
  return rows[0]?.icon ?? null;
}

export async function activeInstallIds(db: Queryable): Promise<Set<string>> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM agent_installs WHERE finished_at IS NULL',
  );
  return new Set(rows.map((row) => row.id));
}

export async function referencedInstallFolders(db: Queryable): Promise<Set<string>> {
  const { rows } = await db.query<{ folder: string }>(
    `SELECT install_folder AS folder FROM custom_agents WHERE install_folder IS NOT NULL
     UNION
     SELECT folder FROM agent_installs WHERE folder IS NOT NULL
       AND finished_at IS NULL`,
  );
  return new Set(rows.map((row) => row.folder));
}

export async function registryAgentRunsActive(db: Queryable, registryId: string): Promise<boolean> {
  const { rows } = await db.query<{ busy: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM runs r LEFT JOIN custom_agents a ON a.id = r.acp_agent_id
       WHERE r.provider = 'acp' AND r.status IN ('queued', 'running', 'awaiting_approval')
         AND (a.id IS NULL OR a.registry_id = $1)
     ) AS busy`,
    [registryId],
  );
  return rows[0]?.busy ?? false;
}
