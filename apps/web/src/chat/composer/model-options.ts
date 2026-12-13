import {
  isRetiring,
  providerName,
  retirementState,
  shortModelLabel,
  unavailableText,
  type ModelRef,
  type CapabilityOption,
  type ChatSettings,
  type ModelOption,
  type ProviderCapabilities,
} from '@spark-outpost/contracts';

export const AGENT_DEFAULT = 'default';

export function shortLabel(label: string): string {
  return shortModelLabel(label);
}

export function cleanDescription(option: CapabilityOption): string | null {
  const description = option.description?.trim();
  if (!description) return null;
  const parts = description.split(' · ');
  const first = parts[0] ?? '';
  const name = shortLabel(option.label).toLowerCase();
  if (parts.length > 1 && first.toLowerCase().startsWith(name)) return parts.slice(1).join(' · ');
  return description;
}

export function optionLabel(
  option: Pick<CapabilityOption, 'id' | 'label'>,
  capabilities: Pick<ProviderCapabilities, 'provider' | 'agentDefaultModel' | 'models'> | undefined,
): string {
  const own = capabilities?.agentDefaultModel;
  if (!own || option.id === AGENT_DEFAULT || option.id !== own) return option.label;
  if (capabilities.models.some((model) => model.id === AGENT_DEFAULT)) return option.label;
  const owner = providerName(capabilities.provider).replace(/ \(.*\)$/, '');
  return `${option.label} (${owner}’s default)`;
}

export function retiringLabel(model: ModelOption, now: Date): string | null {
  const state = retirementState(model, now);
  if (!state) return null;
  const word = state === 'retired' ? 'Retired' : 'Retiring';
  if (!model.retiresNotBefore) return word;
  const date = new Date(`${model.retiresNotBefore}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `${word} ${date}`;
}

export function visibleModels(
  models: readonly ModelOption[],
  selected: string | null,
  showRetiring: boolean,
  now: Date,
): ModelOption[] {
  const usable = models.filter(
    (model) => model.id === selected || model.availability !== 'unusable',
  );
  if (showRetiring) return usable;
  return usable.filter((model) => model.id === selected || !isRetiring(model, now));
}

export function availabilityTag(
  model: Pick<ModelOption, 'availability'>,
  capabilities: Pick<ProviderCapabilities, 'access'> | undefined,
): string | null {
  if (model.availability === 'unusable') return 'Unavailable';
  const reported = capabilities?.access?.reported === true;
  return reported && model.availability === 'unknown' ? 'Unconfirmed' : null;
}

export interface UnusableChoice {
  text: string;
  switchTo: ModelRef | null;
}

export function unusableChoice(
  selected: string | null,
  capabilities: ProviderCapabilities | undefined,
): UnusableChoice | null {
  const model = capabilities?.models.find((option) => option.id === selected);
  if (!model || model.availability !== 'unusable' || !capabilities?.access) return null;
  return {
    text: unavailableText(capabilities.access.signIn, shortLabel(model.label)),
    switchTo: model.switchTo ?? null,
  };
}

export function selectableEfforts(
  capabilities: ProviderCapabilities | undefined,
  modelId?: string | null,
): CapabilityOption[] {
  const efforts = (capabilities?.efforts ?? []).filter((effort) => effort.id !== AGENT_DEFAULT);
  return effortsOfModel(efforts, capabilities, modelId);
}

export function effortsOfModel<T extends { id: string }>(
  efforts: readonly T[],
  capabilities: Pick<ProviderCapabilities, 'models' | 'defaultModel'> | undefined,
  modelId: string | null | undefined,
): T[] {
  const id = !modelId || modelId === AGENT_DEFAULT ? capabilities?.defaultModel : modelId;
  const levels = capabilities?.models.find((model) => model.id === id)?.efforts;
  return levels ? efforts.filter((effort) => levels.includes(effort.id)) : [...efforts];
}

export function effortFallback(
  effort: string | null,
  capabilities: Pick<ProviderCapabilities, 'models' | 'defaultModel' | 'efforts'> | undefined,
  modelId: string | null | undefined,
): string | null {
  if (!effort || effort === AGENT_DEFAULT) return null;
  const id = !modelId || modelId === AGENT_DEFAULT ? capabilities?.defaultModel : modelId;
  const model = capabilities?.models.find((option) => option.id === id);
  if (!model?.efforts || model.efforts.includes(effort)) return null;
  const labelOf = (level: string) =>
    capabilities?.efforts.find((option) => option.id === level)?.label ?? level;
  const fallback = model.defaultEffort
    ? `its default effort, ${labelOf(model.defaultEffort)}`
    : 'its default effort';
  return `${labelOf(effort)} isn’t offered by ${shortLabel(model.label)}; using ${fallback}.`;
}

export const FAST_LABEL = 'Fast';
export const FAST_SWITCH_LABEL = 'Fast mode';

type RunModels = Pick<ProviderCapabilities, 'models' | 'defaultModel' | 'runsUnlistedModels'>;

function sameCard(model: ModelOption, pin: string): boolean {
  const ids = model.cardIds ?? [];
  return ids.includes(pin) || ids.includes(pin.replace(/\[[^\]]*\]$/, ''));
}

export function runModelId(
  capabilities: RunModels | undefined,
  modelId: string | null | undefined,
): string | null {
  const fallback = capabilities?.defaultModel ?? null;
  if (!modelId || modelId === AGENT_DEFAULT || !capabilities) return fallback;
  const models = capabilities.models;
  const listed =
    models.find((model) => model.id === modelId) ??
    models.find((model) => sameCard(model, modelId));
  if (listed) return listed.id;
  return capabilities.runsUnlistedModels ? modelId : fallback;
}

export function offersFast(
  capabilities: RunModels | undefined,
  modelId: string | null | undefined,
): boolean {
  const id = runModelId(capabilities, modelId);
  return capabilities?.models.find((model) => model.id === id)?.fast === true;
}

export function currentModel(
  settings: Pick<ChatSettings, 'model'>,
  capabilities: ProviderCapabilities | undefined,
): CapabilityOption | null {
  const models = capabilities?.models ?? [];
  const find = (id: string | null | undefined) => models.find((model) => model.id === id);
  const unset = settings.model === null ? find(AGENT_DEFAULT) : undefined;
  return find(settings.model) ?? unset ?? find(capabilities?.defaultModel) ?? null;
}

const EFFORT_NOTES: Record<string, string> = {
  minimal: 'Answers right away',
  low: 'Quick replies, light reasoning',
  medium: 'Balanced for most tasks',
  high: 'Thinks longer on hard problems',
  xhigh: 'Extra depth for tricky work',
  max: 'Deepest reasoning, slowest replies',
  ultra: 'Maximum reasoning, may delegate tasks',
};

export function effortNote(effort: CapabilityOption): string | null {
  return effort.description ?? EFFORT_NOTES[effort.id] ?? null;
}

export function meterLevel(efforts: CapabilityOption[], effort: string | null, bars = 4): number {
  const index = efforts.findIndex((option) => option.id === effort);
  if (index < 0 || efforts.length === 0) return 0;
  return Math.max(1, Math.round(((index + 1) / efforts.length) * bars));
}

const trimZero = (value: string) => value.replace(/\.0$/, '');

export function formatTokens(count: number): string {
  if (count < 1000) return String(Math.round(count));
  const thousands = count / 1000;
  if (thousands < 100) return `${trimZero(thousands.toFixed(1))}K`;
  if (Math.round(thousands) < 1000) return `${Math.round(thousands)}K`;
  return `${trimZero((count / 1_000_000).toFixed(1))}M`;
}
