import type { ProviderId, UpdateProfileRequest } from '@spark-outpost/contracts';
import { getCustomAgent } from './custom-agents.ts';
import type { Queryable } from './db.ts';

export interface StoredDefault {
  default_provider: ProviderId | null;
  default_acp_agent_id: string | null;
}

export interface ProfileDefault {
  defaultProvider: ProviderId | null;
  defaultAcpAgentId: string | null;
}

export function profileDefault(
  profile: StoredDefault,
  connected: readonly ProviderId[],
): ProfileDefault {
  if (profile.default_provider === 'acp' && profile.default_acp_agent_id) {
    return { defaultProvider: 'acp', defaultAcpAgentId: profile.default_acp_agent_id };
  }
  const provider = profile.default_provider;
  const defaultProvider =
    provider && provider !== 'acp' && connected.includes(provider)
      ? provider
      : (connected[0] ?? null);
  return { defaultProvider, defaultAcpAgentId: null };
}

type DefaultUpdate = Pick<UpdateProfileRequest, 'defaultProvider' | 'defaultAcpAgentId'>;

export async function defaultProblem(
  db: Queryable,
  workspaceId: string,
  update: DefaultUpdate,
  connected: () => Promise<readonly ProviderId[]>,
): Promise<string | null> {
  if (!update.defaultProvider) return null;
  if (update.defaultProvider !== 'acp') {
    const usable = (await connected()).includes(update.defaultProvider);
    return usable ? null : 'Connect this provider before making it the default.';
  }
  const agentId = update.defaultAcpAgentId ?? null;
  const agent = agentId ? await getCustomAgent(db, workspaceId, agentId) : null;
  return agent ? null : 'Add this agent before making it the default.';
}

export async function saveDefaultAgent(
  db: Queryable,
  workspaceId: string,
  update: DefaultUpdate,
): Promise<void> {
  if (!update.defaultProvider) return;
  const agentId = update.defaultProvider === 'acp' ? (update.defaultAcpAgentId ?? null) : null;
  await db.query('UPDATE profiles SET default_acp_agent_id = $2 WHERE workspace_id = $1', [
    workspaceId,
    agentId,
  ]);
}
