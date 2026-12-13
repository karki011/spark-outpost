import {
  autonomyLabel,
  type ProviderCapabilities,
  type ThreadStartedWith,
} from '@spark-outpost/contracts';
import { modelName } from '../../tasks/model-names.ts';
import { AGENT_DEFAULT } from '../composer/model-options.ts';
import { modeLabel } from '../composer/mode-summary.ts';
import { onAgentDefaultName } from '../composer/shown-model.ts';

function startedModel(
  model: string | null,
  ranModel: string | null,
  options: readonly { id: string; label: string }[],
): string {
  if (model !== null && model !== AGENT_DEFAULT) return modelName(options, model);
  return onAgentDefaultName(ranModel ? modelName(options, ranModel) : null);
}

export function startedWithLine(
  startedWith: ThreadStartedWith,
  capabilities: ProviderCapabilities | undefined,
  branch: string | null,
  ranModel: string | null = null,
): string {
  const effort = capabilities?.efforts.find((option) => option.id === startedWith.effort);
  const parts = [
    startedModel(startedWith.model, ranModel, capabilities?.models ?? []),
    startedWith.effort ? `${(effort?.label ?? startedWith.effort).toLowerCase()} effort` : null,
    startedWith.agentMode ? modeLabel(capabilities?.modes ?? [], startedWith.agentMode) : null,
    startedWith.level ? autonomyLabel(startedWith.level) : null,
    branch ? `branch ${branch}` : null,
  ];
  return `Started with ${parts.filter(Boolean).join(' · ')}`;
}
