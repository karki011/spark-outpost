import type { CustomAgent } from '@spark-outpost/contracts';
import type { AgentLaunch } from '../agents/acp/agents.ts';
import { findCustomAgent } from '../persistence/custom-agents.ts';
import type { Queryable } from '../persistence/db.ts';
import { ProviderError } from '../providers/provider.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { withFolderTrust } from './folder-trust.ts';
import { isProgram } from './found-agents.ts';
import { readAgentSecrets } from './secrets.ts';

export const REMOVED_AGENT = 'This chat’s agent was removed. Pick another agent.';

export async function missingInstalledCopy(
  agent: Pick<CustomAgent, 'name' | 'installFolder' | 'command'>,
): Promise<string | null> {
  if (agent.installFolder === null || (await isProgram(agent.command))) return null;
  return `${agent.name}’s installed copy is gone. Reinstall it in Settings → AI providers.`;
}

function runsPackage(agent: Pick<CustomAgent, 'source' | 'installFolder'>): boolean {
  return agent.source === 'registry' && agent.installFolder === null;
}

export function customAgentLaunch(
  agent: Pick<
    CustomAgent,
    | 'source'
    | 'installFolder'
    | 'command'
    | 'args'
    | 'env'
    | 'secretEnvKeys'
    | 'trustProjectFolders'
  >,
  secretValues: Readonly<Record<string, string>>,
): AgentLaunch {
  const secrets = Object.fromEntries(
    agent.secretEnvKeys.flatMap((name) => {
      const value = secretValues[name];
      return value === undefined ? [] : [[name, value] as const];
    }),
  );
  return withFolderTrust(agent, {
    command: agent.command,
    args: [...agent.args],
    env: { ...agent.env, ...secrets },
    ...(runsPackage(agent) ? { ownFolder: true } : {}),
  });
}

export type NamedLaunch = AgentLaunch & { agentName?: string };

export type CustomAgentLauncher = (agentId: string | null) => Promise<NamedLaunch>;

export function customAgentLauncher(
  db: Queryable,
  secrets: Pick<SecretStore, 'get'>,
): CustomAgentLauncher {
  return (agentId) => loadCustomAgentLaunch(db, secrets, agentId);
}

async function loadCustomAgentLaunch(
  db: Queryable,
  secrets: Pick<SecretStore, 'get'>,
  agentId: string | null,
): Promise<NamedLaunch> {
  const agent = agentId ? await findCustomAgent(db, agentId) : null;
  if (!agent) throw new ProviderError(REMOVED_AGENT);
  const missing = await missingInstalledCopy(agent);
  if (missing) throw new ProviderError(missing);
  const launch = customAgentLaunch(agent, await readAgentSecrets(secrets, agent.id));
  return { ...launch, agentName: agent.name };
}
