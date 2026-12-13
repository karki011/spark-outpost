import { z } from 'zod';
import { providerModeIds } from './agent-modes.ts';
import { delegationTierSchema } from './delegation-tiers.ts';
import { isGatedProvider, needsGatedProvider, providerIdSchema } from './provider-ids.ts';

export const WORKFLOW_AGENT_EMPTY =
  'An agent choice names a provider, model, effort, mode or tier.';
export const WORKFLOW_AGENT_TIER_AND_MODEL = 'An agent choice names a tier or a model, not both.';
export const WORKFLOW_AGENT_CUSTOM_ID =
  'A custom agent is named by provider acp with its acpAgentId, and acpAgentId only with acp.';
export const STEPS_NEED_GATED = needsGatedProvider('Workflow steps');

export const workflowAgentSchema = z
  .object({
    provider: providerIdSchema.optional(),
    acpAgentId: z.uuid().optional(),
    model: z.string().trim().min(1).max(200).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
    agentMode: z.string().trim().min(1).max(60).optional(),
    tier: delegationTierSchema.optional(),
  })
  .refine((agent) => Object.values(agent).some((value) => value !== undefined), {
    message: WORKFLOW_AGENT_EMPTY,
  })
  .refine((agent) => agent.tier === undefined || agent.model === undefined, {
    message: WORKFLOW_AGENT_TIER_AND_MODEL,
    path: ['tier'],
  })
  .refine((agent) => (agent.provider === 'acp') === (agent.acpAgentId !== undefined), {
    message: WORKFLOW_AGENT_CUSTOM_ID,
    path: ['acpAgentId'],
  });
export type WorkflowAgent = z.infer<typeof workflowAgentSchema>;

export const agentLevelSchema = z.enum(['step', 'workflow']);
export type AgentLevel = z.infer<typeof agentLevelSchema>;

export const agentLayerSchema = z.object({
  from: agentLevelSchema,
  agent: workflowAgentSchema,
});
export type AgentLayer = z.infer<typeof agentLayerSchema>;

export const failedStepAgentSchema = z.object({
  provider: providerIdSchema,
  acpAgentId: z.uuid().optional(),
  model: z.string().max(200).optional(),
  tier: delegationTierSchema.optional(),
  effort: z.string().max(40).optional(),
  from: z.enum(['step', 'workflow', 'assigned']),
});
export type FailedStepAgent = z.infer<typeof failedStepAgentSchema>;

export interface AgentModels {
  models(provider: string): readonly { id: string; label: string }[];
}

export interface AgentProblem {
  stepId: string;
  text: string;
}

export const WORKFLOW_LEVEL = '';

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function providerOffersModel(
  models: readonly { id: string; label: string }[],
  wanted: string,
): boolean {
  if (models.length === 0) return true;
  return models.some((model) => model.id === wanted || sameText(model.label, wanted));
}

function where(stepId: string): string {
  return stepId === WORKFLOW_LEVEL ? 'The workflow' : stepId;
}

export function agentProblems(
  stepId: string,
  agent: WorkflowAgent | undefined,
  below: string | undefined,
  facts: AgentModels,
): AgentProblem[] {
  if (!agent) return [];
  const provider = agent.provider ?? below;
  const problems: AgentProblem[] = [];
  const add = (text: string) => problems.push({ stepId, text });
  if (provider === undefined || !isGatedProvider(provider)) return problems;
  if (agent.model !== undefined && !providerOffersModel(facts.models(provider), agent.model)) {
    add(`${where(stepId)} names the model ${agent.model}, which ${provider} doesn't offer.`);
  }
  if (agent.agentMode !== undefined && !providerModeIds(provider).includes(agent.agentMode)) {
    add(`${where(stepId)} names the mode ${agent.agentMode}, which ${provider} doesn't offer.`);
  }
  return problems;
}

export function workflowAgentProblems(
  workflow: {
    agent?: WorkflowAgent | undefined;
    steps: readonly { id: string; agent?: WorkflowAgent | undefined }[];
  },
  facts: AgentModels,
): AgentProblem[] {
  const below = workflow.agent?.provider;
  return [
    ...agentProblems(WORKFLOW_LEVEL, workflow.agent, undefined, facts),
    ...workflow.steps.flatMap((step) => agentProblems(step.id, step.agent, below, facts)),
  ];
}

export function namedProviders(workflow: {
  agent?: WorkflowAgent | undefined;
  steps: readonly { agent?: WorkflowAgent | undefined }[];
}): string[] {
  const named = [workflow.agent, ...workflow.steps.map((step) => step.agent)].flatMap((agent) =>
    agent?.provider ? [agent.provider] : [],
  );
  return [...new Set(named)];
}

export function agentModes(workflow: {
  agent?: WorkflowAgent | undefined;
  steps: readonly { agent?: WorkflowAgent | undefined }[];
}): { provider: string | undefined; mode: string }[] {
  const below = workflow.agent?.provider;
  const levels = [
    { agent: workflow.agent, below: undefined },
    ...workflow.steps.map((step) => ({ agent: step.agent, below })),
  ];
  return levels.flatMap(({ agent, below: under }) =>
    agent?.agentMode ? [{ provider: agent.provider ?? under, mode: agent.agentMode }] : [],
  );
}
