import { acpV2Enabled } from '../../persistence/acp-v2-settings.ts';
import type { Queryable } from '../../persistence/db.ts';
import type { ProbeCapabilities, ReadModelFacts } from '../../model-cards/refresh-sweep.ts';
import { fakeCapabilities } from '../../providers/fake.ts';
import type { SecretStore } from '../../setup/secrets.ts';
import type { CliLocator } from './agent-cli.ts';
import { agentDefinitions } from './agents.ts';
import { readAgentModelFacts } from './codex-model-facts.ts';
import { probeCapabilities } from './probe.ts';

export interface AgentProbes {
  probe: ProbeCapabilities;
  readFacts: ReadModelFacts;
}

export function agentProbes(
  fake: boolean,
  secrets: Pick<SecretStore, 'get'>,
  locateCli: CliLocator,
  db: Queryable,
  workspaceId: string,
): AgentProbes {
  return {
    probe: async (provider) => ({
      provider,
      ...(fake
        ? fakeCapabilities(provider)
        : await probeCapabilities(agentDefinitions[provider], {
            secrets,
            locateCli,
            acpV2: await acpV2Enabled(db, workspaceId),
          })),
    }),
    readFacts: (provider) =>
      fake ? Promise.resolve(null) : readAgentModelFacts(agentDefinitions[provider], locateCli),
  };
}
