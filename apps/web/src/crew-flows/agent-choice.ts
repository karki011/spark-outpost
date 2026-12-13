import {
  DELEGATION_TIER_LABELS,
  type DelegationTier,
  providerModeIds,
  providerName,
  translateMode,
  STEPS_NEED_GATED,
  type AgentLayer,
  type CustomAgent,
  type ProviderSetup,
  type WorkflowAgent,
} from '@spark-outpost/contracts';
import type { PickerChoice } from '../ui/ChoicePicker.tsx';
import {
  inParens,
  inSentence,
  MODE_FROM_CHAT,
  modeSourceWords,
  modeWords,
  SOURCE_WORDS,
} from './agent-words.ts';

export const NO_AGENT = '';

export type AgentSource = 'step' | 'workflow' | 'spark' | 'inherited';

export interface ShownAgent {
  provider: string | null;
  acpAgentId: string | null;
  model: string | null;
  effort: string | null;
  source: AgentSource;
}

interface AgentLike {
  provider: string | null;
  model: string | null;
  effort: string | null;
}

const CUSTOM = 'acp:';

export function agentKey(agent: WorkflowAgent | undefined): string {
  if (!agent?.provider) return NO_AGENT;
  return agent.provider === 'acp' ? `${CUSTOM}${agent.acpAgentId ?? ''}` : agent.provider;
}

function clean(agent: Partial<WorkflowAgent>): WorkflowAgent | undefined {
  const kept = Object.fromEntries(
    Object.entries(agent).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  ) as WorkflowAgent;
  return Object.keys(kept).length > 0 ? kept : undefined;
}

export function withAgentKey(key: string): WorkflowAgent | undefined {
  if (key === NO_AGENT) return undefined;
  if (key.startsWith(CUSTOM)) return { provider: 'acp', acpAgentId: key.slice(CUSTOM.length) };
  return clean({ provider: key as WorkflowAgent['provider'] });
}

export function patchAgent(
  agent: WorkflowAgent | undefined,
  patch: Partial<Record<keyof WorkflowAgent, string | null>>,
): WorkflowAgent | undefined {
  const next: Record<string, unknown> = { ...agent };
  for (const [field, value] of Object.entries(patch)) next[field] = value ?? undefined;
  if (patch.model) delete next.tier;
  return clean(next as Partial<WorkflowAgent>);
}

function layer(shown: ShownAgent, agent: WorkflowAgent | undefined, source: AgentSource) {
  if (!agent) return shown;
  const next = { ...shown };
  if (agent.provider && agent.provider !== shown.provider) {
    Object.assign(next, { provider: agent.provider, model: null, effort: null, source });
    next.acpAgentId = agent.acpAgentId ?? null;
  }
  if (agent.model) Object.assign(next, { model: agent.model, source });
  if (agent.tier) Object.assign(next, { model: null, source });
  if (agent.effort) Object.assign(next, { effort: agent.effort, source });
  return next;
}

function shownAgent(
  spark: AgentLike | undefined,
  workflow: WorkflowAgent | undefined,
  step: WorkflowAgent | undefined,
): ShownAgent {
  const own: ShownAgent = {
    provider: spark?.provider ?? null,
    acpAgentId: null,
    model: spark?.model ?? null,
    effort: spark?.effort ?? null,
    source: spark?.provider ? 'spark' : 'inherited',
  };
  return layer(layer(own, workflow, 'workflow'), step, 'step');
}

export interface RunStepAgent extends ShownAgent {
  tier: DelegationTier | null;
  agentMode: string | null;
  modeSource: AgentSource;
}

function modeOn(wanted: string, provider: string | null): string | null {
  if (!provider || providerModeIds(provider).includes(wanted)) return wanted;
  return translateMode(null, wanted, provider);
}

export function runStepAgent(
  spark: (AgentLike & { agentMode: string | null }) | undefined,
  layers: readonly AgentLayer[] = [],
): RunStepAgent {
  let shown = shownAgent(spark, undefined, undefined);
  let agentMode = spark?.agentMode ?? null;
  let modeSource: AgentSource = agentMode ? 'spark' : 'inherited';
  let tier: DelegationTier | null = null;
  for (const { from, agent } of [...layers].reverse()) {
    const before = shown.provider;
    shown = layer(shown, agent, from);
    if (shown.provider !== before) {
      agentMode = translateMode(before, agentMode, shown.provider);
      tier = null;
    }
    if (agent.model) tier = null;
    if (agent.tier) tier = agent.tier;
    if (agent.agentMode) {
      agentMode = modeOn(agent.agentMode, shown.provider);
      modeSource = from;
    }
  }
  return { ...shown, tier, agentMode, modeSource };
}

type SparkAgent = AgentLike & { agentMode: string | null };

export function stepAgent(
  spark: SparkAgent | undefined,
  workflow: WorkflowAgent | undefined,
  step: WorkflowAgent | undefined,
): RunStepAgent {
  const layers: AgentLayer[] = [
    ...(step ? [{ from: 'step' as const, agent: step }] : []),
    ...(workflow ? [{ from: 'workflow' as const, agent: workflow }] : []),
  ];
  return runStepAgent(spark, layers);
}

export interface KeepLabels {
  model: string;
  effort: string;
  mode: string;
}

interface KeepNames {
  model: (id: string) => string;
  mode: (id: string) => string;
}

export function sourceWord(source: AgentSource): string {
  return SOURCE_WORDS[source === 'inherited' ? 'chat' : source];
}

function keepSource(source: AgentSource): string {
  return source === 'inherited' ? '' : ` ${inParens(sourceWord(source))}`;
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function keepLabels(
  spark: SparkAgent | undefined,
  workflow: WorkflowAgent | undefined,
  step: WorkflowAgent | undefined,
  provider: string,
  names: KeepNames,
): KeepLabels {
  const switched = step?.provider
    ? { provider: step.provider, ...(step.acpAgentId ? { acpAgentId: step.acpAgentId } : {}) }
    : undefined;
  const kept = stepAgent(spark, workflow, switched);
  const fallback = `${provider} default`;
  const modelFrom = keepSource(workflow?.model || workflow?.tier ? 'workflow' : 'spark');
  const effortFrom = keepSource(workflow?.effort ? 'workflow' : 'spark');
  const keptModel = kept.model
    ? `${names.model(kept.model)}${modelFrom}`
    : kept.tier
      ? `${DELEGATION_TIER_LABELS[kept.tier]}${modelFrom}`
      : fallback;
  return {
    model: step?.tier ? `${DELEGATION_TIER_LABELS[step.tier]}${keepSource('step')}` : keptModel,
    effort: kept.effort ? `${capitalized(kept.effort)}${effortFrom}` : fallback,
    mode: kept.agentMode
      ? `${modeWords(names.mode(kept.agentMode))}${keepSource(kept.modeSource)}`
      : MODE_FROM_CHAT,
  };
}

export function ownSource(resolved: Pick<RunStepAgent, 'source' | 'modeSource'>): AgentSource {
  return resolved.source !== 'inherited' ? resolved.source : resolved.modeSource;
}

export function modeSourceApart(
  resolved: Pick<RunStepAgent, 'source' | 'modeSource'>,
): AgentSource | null {
  const { source, modeSource } = resolved;
  const apart = source !== 'inherited' && modeSource !== 'inherited' && modeSource !== source;
  return apart ? modeSource : null;
}

export function sourceWords(resolved: Pick<RunStepAgent, 'source' | 'modeSource'>): string {
  const apart = modeSourceApart(resolved);
  const own = inSentence(sourceWord(ownSource(resolved)));
  return apart ? `${own}; ${inSentence(modeSourceTag(apart))}` : own;
}

export function modeSourceTag(source: AgentSource): string {
  return modeSourceWords(source === 'inherited' ? 'chat' : source);
}

export function agentName(
  provider: string | null,
  acpAgentId: string | null,
  custom: readonly Pick<CustomAgent, 'id' | 'name'>[],
): string {
  if (provider === 'acp') {
    const name = custom.find((agent) => agent.id === acpAgentId)?.name ?? 'Custom agent';
    return `${name} (custom)`;
  }
  return provider ? providerName(provider) : 'The chat’s agent';
}

export function agentLine(
  shown: Pick<ShownAgent, 'provider' | 'acpAgentId' | 'model' | 'effort'>,
  custom: readonly Pick<CustomAgent, 'id' | 'name'>[],
  tierLabel: string | null = null,
): string {
  const effort = shown.effort ? shown.effort.charAt(0).toUpperCase() + shown.effort.slice(1) : null;
  return [agentName(shown.provider, shown.acpAgentId, custom), shown.model ?? tierLabel, effort]
    .filter(Boolean)
    .join(' · ');
}

const DEFAULT_MARK = ' (default)';

export function modeChoiceLabel(label: string): string {
  if (!label.endsWith(DEFAULT_MARK)) return modeWords(label);
  return `${modeWords(label.slice(0, -DEFAULT_MARK.length))}${DEFAULT_MARK}`;
}

export function markChosen(
  choices: readonly PickerChoice[],
  value: string | null | undefined,
  from: string | undefined,
): PickerChoice[] {
  if (!value || !from) return [...choices];
  return choices.map((choice) =>
    choice.id === value ? { ...choice, label: `${choice.label} ${from}` } : choice,
  );
}

export const NOT_SET_UP = 'Not set up · set it up in Settings → AI providers';

export function agentChoices(
  providers: readonly ProviderSetup[],
  custom: readonly Pick<CustomAgent, 'id' | 'name'>[],
  empty: string,
): PickerChoice[] {
  const ready = providers.filter((provider) => provider.connection);
  const missing = providers.filter((provider) => !provider.connection);
  return [
    { id: NO_AGENT, label: empty },
    ...ready.map((provider) => ({ id: provider.id, label: provider.name })),
    ...custom.map((agent) => ({
      id: `${CUSTOM}${agent.id}`,
      label: `${agent.name} (custom)`,
      unavailableReason: `${STEPS_NEED_GATED}.`,
    })),
    ...missing.map((provider) => ({
      id: provider.id,
      label: provider.name,
      unavailableReason: NOT_SET_UP,
    })),
  ];
}

export function missingAgents(
  agents: readonly (WorkflowAgent | undefined)[],
  providers: readonly ProviderSetup[],
): string[] {
  const named = agents.flatMap((agent) => (agent?.provider ? [agent.provider] : []));
  const ready = new Set(providers.filter((p) => p.connection).map((p) => p.id as string));
  const known = new Set(providers.map((p) => p.id as string));
  return [...new Set(named)].filter((provider) => known.has(provider) && !ready.has(provider));
}
