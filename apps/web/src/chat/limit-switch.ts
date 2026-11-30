import {
  retirementState,
  shownModelName,
  type ModelOption,
  type ProviderCapabilities,
} from '@spark-outpost/contracts';

const AT_LIMIT = /usage limit|reached this account's/i;
const AGENT_DEFAULT = 'default';
const MAX_CHOICES = 2;

export function reachedLimit(error: string | null): boolean {
  return error !== null && AT_LIMIT.test(error);
}

function namedIn(model: ModelOption, text: string): boolean {
  const name = shownModelName(model).split(/\s+/)[0];
  return name !== undefined && name !== '' && text.toLowerCase().includes(name.toLowerCase());
}

export function limitSwitchChoices(
  capabilities: ProviderCapabilities | undefined,
  chatModel: string | null,
  details: string | null,
  now: Date,
): ModelOption[] {
  if (!capabilities) return [];
  const current =
    chatModel && chatModel !== AGENT_DEFAULT ? chatModel : capabilities.agentDefaultModel;
  return capabilities.models
    .filter(
      (model) =>
        model.id !== AGENT_DEFAULT &&
        model.id !== current &&
        model.availability !== 'unusable' &&
        retirementState(model, now) !== 'retired' &&
        !(details && namedIn(model, details)),
    )
    .slice(0, MAX_CHOICES);
}
