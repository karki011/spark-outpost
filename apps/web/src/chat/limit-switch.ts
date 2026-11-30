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

function nameWords(model: ModelOption): string[] {
  return shownModelName(model).toLowerCase().split(/\s+/).filter(Boolean);
}

function sharedFirstWord(models: ModelOption[]): string | null {
  const firsts = new Set(models.map((model) => nameWords(model)[0]));
  return models.length > 1 && firsts.size === 1 ? ([...firsts][0] ?? null) : null;
}

function namedIn(model: ModelOption, text: string, shared: string | null): boolean {
  const words = nameWords(model);
  const name = words[0] === shared ? words[1] : words[0];
  return name !== undefined && text.toLowerCase().includes(name);
}

function currentModelTest(
  capabilities: ProviderCapabilities,
  chatModel: string | null,
): (model: ModelOption) => boolean {
  const effective = chatModel ?? capabilities.defaultModel;
  if (effective && effective !== AGENT_DEFAULT) return (model) => model.id === effective;
  const agentDefault = capabilities.agentDefaultModel;
  const defaultOption = capabilities.models.find((model) => model.id === AGENT_DEFAULT);
  const defaultName = defaultOption ? shownModelName(defaultOption) : null;
  return (model) =>
    (agentDefault !== null && agentDefault !== undefined && model.id === agentDefault) ||
    (defaultName !== null && shownModelName(model) === defaultName);
}

export function limitSwitchChoices(
  capabilities: ProviderCapabilities | undefined,
  chatModel: string | null,
  details: string | null,
  now: Date,
): ModelOption[] {
  if (!capabilities) return [];
  const named = capabilities.models.filter((model) => model.id !== AGENT_DEFAULT);
  const shared = sharedFirstWord(named);
  const isCurrent = currentModelTest(capabilities, chatModel);
  return named
    .filter(
      (model) =>
        !isCurrent(model) &&
        model.availability !== 'unusable' &&
        retirementState(model, now) !== 'retired' &&
        !(details && namedIn(model, details, shared)),
    )
    .slice(0, MAX_CHOICES);
}
