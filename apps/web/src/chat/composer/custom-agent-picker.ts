import {
  customAgentReady,
  isReadOnlyPosture,
  modePosture,
  providerName,
  type ChatSettings,
  type CustomAgent,
  type ProviderCapabilities,
  type ProviderId,
} from '@spark-outpost/contracts';
import { savedAgentIcon } from '../../providers/agents/AgentIcon.tsx';

export interface PickerAgent {
  id: ProviderId;
  name: string;
  acpAgentId?: string;
  icon?: string | null;
}

type AgentChoice = Pick<ChatSettings, 'provider' | 'acpAgentId'>;

export function agentCapabilities(agent: CustomAgent): ProviderCapabilities | undefined {
  const { probe, defaults } = agent;
  if (!probe) return undefined;
  const plain = (choice: { id: string; label: string }) => ({
    id: choice.id,
    label: choice.label,
    description: null,
  });
  return {
    provider: 'acp',
    models: probe.models.map(plain),
    efforts: probe.efforts.map(plain),
    defaultModel: defaults.model ?? probe.current.model,
    modes: probe.modes
      .filter((mode) => !isReadOnlyPosture(modePosture('acp', mode.id)))
      .map((mode) => ({ ...plain(mode), kind: null })),
    defaultMode: defaults.mode ?? probe.current.mode,
    options: [],
    capturedAt: probe.capturedAt,
  };
}

export function chosenAgent(
  settings: AgentChoice,
  agents: readonly CustomAgent[],
): CustomAgent | undefined {
  if (settings.provider !== 'acp') return undefined;
  return agents.find((agent) => agent.id === settings.acpAgentId);
}

export function customAgentName(agent: CustomAgent | undefined): string {
  return agent?.name ?? providerName('acp');
}

export function pickerAgents(
  providers: readonly Pick<PickerAgent, 'id' | 'name'>[],
  agents: readonly CustomAgent[],
  settings: AgentChoice,
): PickerAgent[] {
  const gated = providers.map(({ id, name }) => ({ id, name }));
  const custom = agents
    .filter((agent) => customAgentReady(agent) || chosenAgent(settings, [agent]))
    .map((agent) => ({
      id: 'acp' as const,
      name: agent.name,
      acpAgentId: agent.id,
      icon: savedAgentIcon(agent),
    }));
  return [...gated, ...custom];
}

export function agentKey(agent: Pick<PickerAgent, 'id' | 'acpAgentId'>): string {
  return agent.acpAgentId ? `acp:${agent.acpAgentId}` : agent.id;
}

export function choiceKey(settings: AgentChoice): string | null {
  if (!settings.provider) return null;
  return agentKey({
    id: settings.provider,
    ...(settings.provider === 'acp' && settings.acpAgentId
      ? { acpAgentId: settings.acpAgentId }
      : {}),
  });
}
