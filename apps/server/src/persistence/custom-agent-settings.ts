import {
  DEFAULT_INVOLVEMENT_LEVEL,
  PERMISSION_DO,
  savedModel,
  type ChatSettings,
  type ConfigValues,
  type CustomAgentDefaults,
  type InvolvementLevel,
  type ProviderId,
} from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

export type AgentDefaultsMap = ReadonlyMap<string, CustomAgentDefaults>;

export interface AgentPickRow {
  provider: ProviderId | null;
  acp_agent_id: string | null;
  default_provider: ProviderId | null;
  default_acp_agent_id: string | null;
}

export interface AgentChoices {
  model?: string | null;
  effort?: string;
  agentMode?: string;
  level?: InvolvementLevel;
  options?: ConfigValues;
}

export async function customAgentDefaults(
  db: Queryable,
  workspaceId: string,
): Promise<AgentDefaultsMap> {
  const { rows } = await db.query<{ id: string } & CustomAgentDefaults>(
    `SELECT id, default_model AS model, default_mode AS mode, default_effort AS effort
     FROM custom_agents WHERE workspace_id = $1`,
    [workspaceId],
  );
  return new Map(rows.map(({ id, ...defaults }) => [id, defaults]));
}

function usable(id: string | null, agents: AgentDefaultsMap): string | null {
  return id !== null && agents.has(id) ? id : null;
}

export function chosenCustomAgent(
  row: AgentPickRow,
  agents: AgentDefaultsMap,
  connected: (provider: ProviderId) => boolean,
): string | null {
  if (row.provider === 'acp') {
    const own = usable(row.acp_agent_id, agents);
    if (own) return own;
  } else if (row.provider && connected(row.provider)) {
    return null;
  }
  return row.default_provider === 'acp' ? usable(row.default_acp_agent_id, agents) : null;
}

export function customAgentSettings(
  agentId: string,
  defaults: CustomAgentDefaults,
  chosen: AgentChoices,
  defaultLevel: InvolvementLevel | null,
): ChatSettings {
  return {
    provider: 'acp',
    acpAgentId: agentId,
    model: 'model' in chosen ? savedModel(chosen.model) : defaults.model,
    effort: chosen.effort ?? defaults.effort,
    permission: PERMISSION_DO,
    agentMode: chosen.agentMode ?? defaults.mode,
    level: chosen.level ?? defaultLevel ?? DEFAULT_INVOLVEMENT_LEVEL,
    options: chosen.options ?? {},
  };
}
