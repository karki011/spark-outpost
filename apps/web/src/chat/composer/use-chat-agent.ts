import { useQuery } from '@tanstack/react-query';
import {
  providerName,
  type ChatSettings,
  type ProviderCapabilities,
  type ProviderSetup,
} from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../../api/client.ts';
import { useCustomAgents } from '../../api/custom-agents.ts';
import { agentCapabilities, chosenAgent, customAgentName } from './custom-agent-picker.ts';

type AgentChoice = Pick<ChatSettings, 'provider' | 'acpAgentId'>;

export interface ChatAgent {
  name: string | null;
  capabilities: ProviderCapabilities | undefined;
  custom: boolean;
}

export function useChatAgent(
  settings: AgentChoice | null,
  providers: readonly Pick<ProviderSetup, 'id' | 'name'>[] = [],
): ChatAgent {
  const api = useApi();
  const provider = settings?.provider ?? null;
  const custom = provider === 'acp';
  const gated = useQuery({
    ...capabilitiesQuery(provider && !custom ? provider : 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: provider !== null && !custom,
  });
  const { agents } = useCustomAgents(custom);
  if (custom) {
    const agent = chosenAgent(settings ?? { provider }, agents);
    return {
      name: customAgentName(agent),
      capabilities: agent ? agentCapabilities(agent) : undefined,
      custom,
    };
  }
  const listed = providers.find((entry) => entry.id === provider)?.name;
  return {
    name: listed ?? (provider ? providerName(provider) : null),
    capabilities: gated.data,
    custom,
  };
}
