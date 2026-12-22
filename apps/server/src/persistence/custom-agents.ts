import {
  customAgentProbeSchema,
  customAgentReady,
  customAgentTestSchema,
  type CustomAgent,
  type CustomAgentDefaults,
  type CustomAgentProbe,
  type CustomAgentSource,
  type CustomAgentTest,
} from '@spark-outpost/contracts';
import { knowsFolderTrust } from '../custom-agents/folder-trust.ts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

interface CustomAgentRow {
  id: string;
  name: string;
  source: CustomAgentSource;
  registry_id: string | null;
  version: string | null;
  sha256: string | null;
  command: string;
  args: string[];
  env: Record<string, string>;
  secret_env_keys: string[];
  icon_version: string | null;
  install_folder: string | null;
  probe: unknown;
  last_test: unknown;
  update_available: string | null;
  default_model: string | null;
  default_mode: string | null;
  default_effort: string | null;
  trust_project_folders: boolean;
}

const COLUMNS = `id, name, source, registry_id, version, sha256, command, args, env,
  secret_env_keys, left(encode(sha256(icon), 'hex'), 12) AS icon_version, install_folder, probe,
  last_test, update_available, default_model, default_mode, default_effort, trust_project_folders`;

function storedProbe(value: unknown): CustomAgentProbe | null {
  const parsed = customAgentProbeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function stringEntries(value: unknown): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function toCustomAgent(row: CustomAgentRow): CustomAgent {
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    registryId: row.registry_id,
    version: row.version,
    sha256: row.sha256,
    command: row.command,
    args: row.args,
    env: stringEntries(row.env),
    secretEnvKeys: row.secret_env_keys,
    iconVersion: row.icon_version,
    installFolder: row.install_folder,
    probe: storedProbe(row.probe),
    lastTest: customAgentTestSchema.safeParse(row.last_test).data ?? null,
    updateAvailable: row.update_available,
    defaults: { model: row.default_model, mode: row.default_mode, effort: row.default_effort },
    trustProjectFolders: row.trust_project_folders,
    knowsFolderTrust: knowsFolderTrust({ command: row.command, args: row.args, env: {} }),
  };
}

export async function listCustomAgents(db: Queryable, workspaceId: string): Promise<CustomAgent[]> {
  const { rows } = await db.query<CustomAgentRow>(
    `SELECT ${COLUMNS} FROM custom_agents WHERE workspace_id = $1 ORDER BY created_at, id`,
    [workspaceId],
  );
  return rows.map(toCustomAgent);
}

export async function hasReadyCustomAgent(db: Queryable, workspaceId: string): Promise<boolean> {
  return (await listCustomAgents(db, workspaceId)).some(customAgentReady);
}

export async function getCustomAgent(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<CustomAgent | null> {
  const { rows } = await db.query<CustomAgentRow>(
    `SELECT ${COLUMNS} FROM custom_agents WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  return rows[0] ? toCustomAgent(rows[0]) : null;
}

export async function findCustomAgent(db: Queryable, id: string): Promise<CustomAgent | null> {
  const { rows } = await db.query<CustomAgentRow>(
    `SELECT ${COLUMNS} FROM custom_agents WHERE id = $1`,
    [id],
  );
  return rows[0] ? toCustomAgent(rows[0]) : null;
}

export interface NewCustomAgent {
  name: string;
  source: CustomAgentSource;
  command: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  secretEnvKeys: readonly string[];
  registryId?: string | null;
  version?: string | null;
  sha256?: string | null;
  installFolder?: string | null;
}

export async function insertCustomAgent(
  db: Queryable,
  workspaceId: string,
  agent: NewCustomAgent,
): Promise<CustomAgent> {
  const { rows } = await db.query<CustomAgentRow>(
    `INSERT INTO custom_agents (id, workspace_id, name, source, command, args, env,
       secret_env_keys, registry_id, version, sha256, install_folder)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING ${COLUMNS}`,
    [
      newId(),
      workspaceId,
      agent.name,
      agent.source,
      agent.command,
      [...agent.args],
      JSON.stringify(agent.env),
      [...agent.secretEnvKeys],
      agent.registryId ?? null,
      agent.version ?? null,
      agent.sha256 ?? null,
      agent.installFolder ?? null,
    ],
  );
  return toCustomAgent(rows[0]!);
}

export interface CustomAgentChange {
  name?: string | undefined;
  command?: string | undefined;
  args?: readonly string[] | undefined;
  env?: Readonly<Record<string, string>> | undefined;
  secretEnvKeys?: readonly string[] | undefined;
  probe?: CustomAgentProbe | null | undefined;
  lastTest?: CustomAgentTest | undefined;
  defaults?: CustomAgentDefaults | undefined;
  trustProjectFolders?: boolean | undefined;
}

function changeColumns(change: CustomAgentChange): [string, unknown][] {
  const columns: [string, unknown][] = [];
  if (change.name !== undefined) columns.push(['name', change.name]);
  if (change.command !== undefined) columns.push(['command', change.command]);
  if (change.args !== undefined) columns.push(['args', [...change.args]]);
  if (change.env !== undefined) columns.push(['env', JSON.stringify(change.env)]);
  if (change.secretEnvKeys !== undefined) {
    columns.push(['secret_env_keys', [...change.secretEnvKeys]]);
  }
  if (change.probe !== undefined) {
    columns.push(['probe', change.probe ? JSON.stringify(change.probe) : null]);
  }
  if (change.lastTest) columns.push(['last_test', JSON.stringify(change.lastTest)]);
  if (change.trustProjectFolders !== undefined) {
    columns.push(['trust_project_folders', change.trustProjectFolders]);
  }
  if (change.defaults) {
    columns.push(['default_model', change.defaults.model]);
    columns.push(['default_mode', change.defaults.mode]);
    columns.push(['default_effort', change.defaults.effort]);
  }
  return columns;
}

export async function updateCustomAgent(
  db: Queryable,
  workspaceId: string,
  id: string,
  change: CustomAgentChange,
): Promise<CustomAgent | null> {
  const columns = changeColumns(change);
  if (columns.length === 0) return getCustomAgent(db, workspaceId, id);
  const sets = columns.map(([column], index) => `${column} = $${index + 3}`);
  const { rows } = await db.query<CustomAgentRow>(
    `UPDATE custom_agents SET ${sets.join(', ')}, updated_at = now()
     WHERE workspace_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
    [workspaceId, id, ...columns.map(([, value]) => value)],
  );
  return rows[0] ? toCustomAgent(rows[0]) : null;
}

export async function deleteCustomAgent(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<boolean> {
  await db.query(
    `UPDATE profiles SET default_provider = NULL
     WHERE workspace_id = $1 AND default_provider = 'acp' AND default_acp_agent_id = $2`,
    [workspaceId, id],
  );
  const { rowCount } = await db.query(
    'DELETE FROM custom_agents WHERE workspace_id = $1 AND id = $2',
    [workspaceId, id],
  );
  return (rowCount ?? 0) > 0;
}
