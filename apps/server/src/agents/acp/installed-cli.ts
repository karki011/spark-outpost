import type { AgentCliView, ProviderId } from '@spark-outpost/contracts';
import { installedCliPath, type AgentCli, type CliLocator } from './agent-cli.ts';
import { agentDefinitions } from './agents.ts';
import { atLeast, cliVersion } from './cli-version.ts';

export const CODEX_CLI_EXPECTED = '0.172.0';

const EXPECTED: Readonly<Partial<Record<AgentCli, string>>> = { codex: CODEX_CLI_EXPECTED };

export type CliVersionReader = (path: string) => Promise<string | null>;

export function cliView(cli: AgentCli, version: string | null): AgentCliView | null {
  const expected = EXPECTED[cli];
  if (!expected) return null;
  return { command: cli, version, outdated: version !== null && !atLeast(version, expected) };
}

export async function installedCli(
  provider: ProviderId,
  locate?: CliLocator,
  readVersion: CliVersionReader = cliVersion,
): Promise<AgentCliView | null> {
  const { cli } = agentDefinitions[provider];
  if (cli === null || !EXPECTED[cli]) return null;
  const path = await installedCliPath(cli, locate).catch(() => null);
  return cliView(cli, path ? await readVersion(path) : null);
}
