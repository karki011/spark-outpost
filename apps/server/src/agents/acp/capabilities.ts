import type { NewSessionResponse, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import type { AgentModeOption, ConfigOptionInfo, ConfigValues } from '@spark-outpost/contracts';
import type {
  CapabilityChoice,
  FastOffer,
  ProviderCapabilityReport,
  ReportedModelAccess,
} from '../../providers/provider.ts';
import type { AgentDefinition, AgentOffers } from './agents.ts';
import { sessionOptions } from './legacy-options.ts';
import { CODEX_FAST_OPTION } from './fast-option.ts';
import { choices, currentValue, findOption } from './session-config.ts';

const LEGACY = /^(older|legacy|deprecated)\b/i;

export function legacyWord(description: string | null): string | null {
  const word = LEGACY.exec(description?.trim() ?? '')?.[1];
  return word ? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}` : null;
}

function toChoices(option: SessionConfigOption | undefined): CapabilityChoice[] {
  if (!option) return [];
  return choices(option).map((choice) => ({
    id: choice.value,
    label: choice.name,
    description: choice.description,
  }));
}

function modelChoices(option: SessionConfigOption | undefined): CapabilityChoice[] {
  const marked = toChoices(option).map((choice) => {
    const legacy = legacyWord(choice.description);
    return legacy ? { ...choice, legacy } : choice;
  });
  return [
    ...marked.filter((choice) => !choice.legacy),
    ...marked.filter((choice) => choice.legacy),
  ];
}

function defaultModelAmong(
  models: readonly CapabilityChoice[],
  preferred: string | null,
): string | null {
  const current = models.filter((choice) => !choice.legacy);
  const pool = current.length > 0 ? current : models;
  return pool.some((choice) => choice.id === preferred) ? preferred : (pool[0]?.id ?? null);
}

function modesFrom(options: readonly SessionConfigOption[]): AgentModeOption[] {
  const mode = findOption(options, 'mode');
  if (!mode) return [];
  return choices(mode).map((choice) => ({
    id: choice.value,
    label: choice.name,
    description: choice.description,
    kind: choice.kind,
  }));
}

const CORE_CATEGORIES = ['mode', 'model', 'thought_level'] as const;

export function isCoreOption(
  options: readonly SessionConfigOption[],
  option: SessionConfigOption,
): boolean {
  return CORE_CATEGORIES.some((category) => findOption(options, category) === option);
}

function configInfo(option: SessionConfigOption): ConfigOptionInfo {
  const base = {
    id: option.id,
    name: option.name,
    description: option.description ?? null,
    category: option.category ?? null,
  };
  if (option.type === 'boolean') {
    return { ...base, type: 'boolean', currentValue: option.currentValue };
  }
  return {
    ...base,
    type: 'select',
    currentValue: option.currentValue,
    choices: choices(option).map((choice) => ({
      id: choice.value,
      label: choice.name,
      description: choice.description,
      group: choice.group,
    })),
  };
}

export function currentValues(
  options: readonly SessionConfigOption[],
  fastOption?: string,
): ConfigValues {
  return Object.fromEntries(
    options
      .filter((option) => !isCoreOption(options, option))
      .map((option) => [
        option.id,
        option.id === CODEX_FAST_OPTION && option.id === fastOption && option.type === 'select'
          ? option.currentValue === 'fast'
          : option.currentValue,
      ]),
  );
}

function extraOptions(
  options: readonly SessionConfigOption[],
  fastOption: string | undefined,
): ConfigOptionInfo[] {
  return options
    .filter((option) => !isCoreOption(options, option) && option.id !== fastOption)
    .filter((option) => option.type === 'boolean' || option.type === 'select')
    .map(configInfo);
}

export function fastToggle(
  options: readonly SessionConfigOption[],
  fastOption: string | undefined,
): SessionConfigOption | null {
  const option = options.find((candidate) => candidate.id === fastOption);
  if (option?.type === 'boolean') return option;
  if (option?.type !== 'select' || option.id !== CODEX_FAST_OPTION) return null;
  const speeds = choices(option).map((choice) => choice.value);
  return speeds.includes('off') && speeds.includes('fast') ? option : null;
}

function fastOffer(
  options: readonly SessionConfigOption[],
  fastOption: string | undefined,
): FastOffer | null {
  const model = currentValue(options, 'model');
  if (!fastOption || model === null) return null;
  return { model, offered: fastToggle(options, fastOption) !== null };
}

export function capabilitiesFrom(
  options: readonly SessionConfigOption[],
  defaultsFrom: readonly SessionConfigOption[] = options,
  fastOption?: string,
): ProviderCapabilityReport {
  const models = modelChoices(findOption(options, 'model'));
  const fast = fastOffer(options, fastOption);
  return {
    models,
    efforts: toChoices(findOption(options, 'thought_level')),
    defaultModel: defaultModelAmong(models, currentValue(defaultsFrom, 'model')),
    modes: modesFrom(options),
    defaultMode: currentValue(defaultsFrom, 'mode'),
    options: extraOptions(defaultsFrom, fastOption),
    ...(fast ? { fast: [fast] } : {}),
  };
}

export function reportedAccess(
  definition: Pick<AgentDefinition, 'reportsModelAccess' | 'unlistedModels'>,
  initial: readonly SessionConfigOption[],
): ReportedModelAccess {
  return {
    reported: definition.reportsModelAccess === true,
    unlisted: definition.unlistedModels?.(initial) ?? [],
  };
}

export function sessionCapabilities(
  response: NewSessionResponse,
  fastOption?: string,
): ProviderCapabilityReport {
  const options = sessionOptions(response);
  return capabilitiesFrom(options, options, fastOption);
}

export function offeredCapabilities(
  report: ProviderCapabilityReport,
  offers: AgentOffers | undefined,
): ProviderCapabilityReport {
  if (!offers) return report;
  const models = report.models.filter((choice) => offers.models.includes(choice.id));
  const efforts = report.efforts.filter((choice) => offers.efforts.includes(choice.id));
  return {
    ...report,
    models,
    efforts,
    defaultModel: defaultModelAmong(models, report.defaultModel),
  };
}
