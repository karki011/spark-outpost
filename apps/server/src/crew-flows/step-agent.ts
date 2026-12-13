import {
  DELEGATION_TIER_LABELS,
  providerModeIds,
  providerName,
  translateMode,
  type AgentLayer,
  type FailedStepAgent,
  type SparkAssigned,
  type SparkAssignment,
  type SparkSettingFrom,
  type WorkflowAgent,
} from '@spark-outpost/contracts';
import type { SparkRunSettings } from '../orchestration/spark-settings.ts';
import { firstReportedEffort } from '../providers/efforts.ts';
import { pickModel, type AssignFacts } from './assigned-settings.ts';

export const NO_SWAP = 'Spark doesn’t swap in another agent.';

export interface StepAgentDeps {
  facts: (provider: string) => Promise<AssignFacts>;
  setUp: (provider: string) => boolean;
  customAgentName: (id: string) => Promise<string | null>;
  appliesMode: boolean;
}

type Source = SparkSettingFrom | 'assigned';

interface Layer {
  from: Source;
  agent: WorkflowAgent;
}

export type StepAgent =
  | { settings: SparkRunSettings; assigned: SparkAssigned | null; failed: null }
  | { settings: null; assigned: null; failed: string; attempted: FailedStepAgent };

export function notSetUp(name: string): string {
  return `${name} isn’t set up on this Mac. ${NO_SWAP}`;
}

export function customAgentStep(name: string): string {
  return `${name} is a custom agent, and workflow steps run with Spark’s read-only gate, which custom agents can’t keep. ${NO_SWAP}`;
}

export function assignedLayer(assignment: SparkAssignment | null): Layer[] {
  if (!assignment) return [];
  const { provider, acpAgentId, tier, model, effort } = assignment;
  const agent: WorkflowAgent = {
    ...(provider ? { provider } : {}),
    ...(acpAgentId ? { acpAgentId } : {}),
    ...(tier ? { tier } : model ? { model } : {}),
    ...(effort ? { effort } : {}),
  };
  return [{ from: 'assigned', agent }];
}

function assignedOf(assignment: WorkflowAgent): SparkAssigned {
  if (assignment.tier) return assignment.tier;
  return assignment.model ? 'model' : 'agent';
}

async function providerProblem(agent: WorkflowAgent, deps: StepAgentDeps): Promise<string | null> {
  const { provider } = agent;
  if (!provider) return null;
  if (provider === 'acp') {
    const name = agent.acpAgentId ? await deps.customAgentName(agent.acpAgentId) : null;
    return name ? customAgentStep(name) : notSetUp('That custom agent');
  }
  return deps.setUp(provider) ? null : notSetUp(providerName(provider));
}

function modeFor(wanted: string, provider: string): string | null {
  if (providerModeIds(provider).includes(wanted)) return wanted;
  return translateMode(null, wanted, provider);
}

async function applyLayer(
  current: SparkRunSettings,
  layer: Layer,
  deps: StepAgentDeps,
): Promise<SparkRunSettings | string> {
  const { agent, from } = layer;
  const problem = await providerProblem(agent, deps);
  if (problem) return problem;
  let next = { ...current };
  const switching = agent.provider !== undefined && agent.provider !== current.provider;
  if (switching) {
    next = {
      ...next,
      provider: agent.provider!,
      model: null,
      effort: null,
      agentMode: translateMode(current.provider, current.agentMode, agent.provider!),
    };
    delete next.tier;
  }
  const picksModel = agent.tier !== undefined || agent.model !== undefined;
  if (picksModel || agent.effort !== undefined) {
    const facts = await deps.facts(next.provider);
    const picked = picksModel ? pickModel(agent, facts) : null;
    if (picksModel && !picked) {
      if (from === 'assigned' && !switching) return current;
      return modelProblem(agent, next.provider);
    }
    if (picked) next.model = picked.model;
    if (picked) next = withTier(next, from === 'assigned' ? undefined : agent.tier);
    const efforts = facts.models.find((model) => model.id === next.model)?.efforts;
    const wanted = agent.effort?.toLowerCase();
    next.effort = firstReportedEffort([wanted, next.effort], efforts ?? facts.efforts);
  }
  const setsAgent = switching || picksModel || agent.effort !== undefined;
  if (setsAgent && from !== 'assigned') next.agentFrom = from;
  if (agent.agentMode !== undefined && deps.appliesMode && from !== 'assigned') {
    next.agentMode = modeFor(agent.agentMode, next.provider);
    next.modeFrom = from;
  }
  return next;
}

function withTier(settings: SparkRunSettings, tier: WorkflowAgent['tier']): SparkRunSettings {
  const next: SparkRunSettings = { ...settings };
  if (tier) next.tier = tier;
  else delete next.tier;
  return next;
}

function attemptedAgent(current: SparkRunSettings, layer: Layer): FailedStepAgent {
  const { agent, from } = layer;
  const provider = agent.provider ?? current.provider;
  const same = provider === current.provider;
  return {
    provider: provider as FailedStepAgent['provider'],
    ...(agent.acpAgentId ? { acpAgentId: agent.acpAgentId } : {}),
    ...(agent.tier ? { tier: agent.tier } : {}),
    ...(agent.model
      ? { model: agent.model }
      : !agent.tier && same && current.model
        ? { model: current.model }
        : {}),
    ...(agent.effort ? { effort: agent.effort.toLowerCase() } : {}),
    from: from === 'assigned' ? 'assigned' : from === 'workflow' ? 'workflow' : 'step',
  };
}

function modelProblem(agent: WorkflowAgent, provider: string): string {
  const name = providerName(provider);
  if (agent.tier) {
    return `No ${DELEGATION_TIER_LABELS[agent.tier]} model is set for ${name}. ${NO_SWAP}`;
  }
  return `${name} doesn’t offer the model ${agent.model}. ${NO_SWAP}`;
}

export async function resolveStepAgent(
  base: SparkRunSettings,
  layers: readonly AgentLayer[],
  assignment: SparkAssignment | null,
  deps: StepAgentDeps,
): Promise<StepAgent> {
  const ordered: Layer[] = [...assignedLayer(assignment), ...layers].reverse();
  let settings = base;
  let assigned: SparkAssigned | null = null;
  for (const layer of ordered) {
    const next = await applyLayer(settings, layer, deps);
    if (typeof next === 'string') {
      return {
        settings: null,
        assigned: null,
        failed: next,
        attempted: attemptedAgent(settings, layer),
      };
    }
    if (layer.from === 'assigned' && next !== settings) assigned = assignedOf(layer.agent);
    settings = next;
  }
  return { settings, assigned, failed: null };
}
