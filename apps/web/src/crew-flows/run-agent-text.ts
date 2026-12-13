import {
  DELEGATION_TIER_LABELS,
  providerName,
  type CrewMember,
  type CustomAgent,
  type FailedStepAgent,
  type WorkflowRunStep,
} from '@spark-outpost/contracts';
import { shortLabel } from '../chat/composer/model-options.ts';
import { agentLine } from './agent-choice.ts';
import { assignedTier, setByText } from '../crew/spark-settings-text.ts';
import { inParens, MODE_FROM_CHAT, tierModelWords } from './agent-words.ts';

const NOT_SET_UP = /isn’t set up on this Mac\. Spark doesn’t swap in another agent\.$/;

export function memberAgent(
  member: CrewMember,
  labelOf: (model: string) => string = shortLabel,
): string {
  const named = member.modelLabel ?? (member.model ? labelOf(member.model) : null);
  const model = tierModelWords(assignedTier(member.spark), named);
  const effort = member.effort
    ? member.effort.charAt(0).toUpperCase() + member.effort.slice(1)
    : null;
  return [providerName(member.provider), model, effort].filter(Boolean).join(' · ');
}

export function memberAgentLine(
  member: CrewMember | undefined,
  labelOf: (model: string) => string = shortLabel,
  mode: string | null = null,
): string | null {
  if (!member) return null;
  const agent = memberAgent(member, labelOf);
  const setBy = setByText(member.spark);
  const agentPart = setBy ? `${agent} ${inParens(setBy)}` : agent;
  return `${agentPart} · ${mode ?? MODE_FROM_CHAT}`;
}

export function notSetUpAgent(step: Pick<WorkflowRunStep, 'state' | 'note'>): boolean {
  return step.state === 'failed' && step.note !== null && NOT_SET_UP.test(step.note);
}

export function failedAgentLine(
  agent: FailedStepAgent,
  custom: readonly Pick<CustomAgent, 'id' | 'name'>[],
  labelOf: (model: string) => string = shortLabel,
): string {
  const tier = agent.tier ? DELEGATION_TIER_LABELS[agent.tier] : null;
  return agentLine(
    {
      ...agent,
      acpAgentId: agent.acpAgentId ?? null,
      model: agent.model ? labelOf(agent.model) : null,
      effort: agent.effort ?? null,
    },
    custom,
    tier,
  );
}

export function failedAgentSetBy(agent: FailedStepAgent): string | null {
  return agent.from === 'assigned'
    ? setByText({ assigned: 'agent' })
    : setByText({ agentFrom: agent.from });
}
