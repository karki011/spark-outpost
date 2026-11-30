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

export function limitSwitchChoices(
  capabilities: ProviderCapabilities | undefined,
  chatModel: string | null,
  details: string | null,
  now: Date,
): ModelOption[] {
  if (!capabilities) return [];
  const current =
    chatModel && chatModel !== AGENT_DEFAULT ? chatModel : capabilities.agentDefaultModel;
  const named = capabilities.models.filter((model) => model.id !== AGENT_DEFAULT);
  const shared = sharedFirstWord(named);
  return named
    .filter(
      (model) =>
        model.id !== current &&
        model.availability !== 'unusable' &&
        retirementState(model, now) !== 'retired' &&
        !(details && namedIn(model, details, shared)),
    )
    .slice(0, MAX_CHOICES);
}
