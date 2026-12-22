import { ProviderError } from '../../providers/provider.ts';
import type { AgentDefinition } from './agents.ts';

export const AGENT_CURRENT_MODE = 'spark-outpost/agent-current-mode';

export const NO_CUSTOM_AGENT = 'This chat has no custom agent. Pick an agent in the composer.';

export function keepsAgentMode(mode: string | null | undefined): boolean {
  return mode === AGENT_CURRENT_MODE;
}

export const customAgentDefinition = {
  id: 'acp',
  name: 'Custom agent',
  cli: null,
  launch: () => {
    throw new ProviderError(NO_CUSTOM_AGENT);
  },
  repoStyle: 'agent',
  readsProjectFolders: true,
  conversationMode: AGENT_CURRENT_MODE,
  askMode: AGENT_CURRENT_MODE,
  doMode: AGENT_CURRENT_MODE,
  inheritsOnlyEnvironment: true,
  oneTimeAnswersOnly: true,
  optionsByCategoryOnly: true,
  signsInThroughAcp: true,
} satisfies AgentDefinition;
