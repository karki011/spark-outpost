import {
  DELEGATION_TIER_LABELS,
  providerName,
  type CrewMember,
  type FailedStepAgent,
  type WorkflowRunStep,
} from '@spark-outpost/contracts';
import { shortLabel } from '../chat/composer/model-options.ts';
import { setByText } from '../crew/spark-settings-text.ts';

const NOT_SET_UP = /isn’t set up on this Mac\. Spark doesn’t swap in another agent\.$/;

export function memberAgentLine(
  member: CrewMember | undefined,
  labelOf: (model: string) => string = shortLabel,
): string | null {
  if (!member) return null;
  const model = member.modelLabel ?? (member.model ? labelOf(member.model) : null);
  const effort = member.effort
    ? member.effort.charAt(0).toUpperCase() + member.effort.slice(1)
    : null;
  const agent = [providerName(member.provider), model, effort].filter(Boolean).join(' · ');
  const setBy = setByText(member.spark);
  return setBy ? `${agent} — ${setBy}` : agent;
}

export function notSetUpAgent(step: Pick<WorkflowRunStep, 'state' | 'note'>): boolean {
  return step.state === 'failed' && step.note !== null && NOT_SET_UP.test(step.note);
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function failedAgentLine(
  agent: FailedStepAgent,
  labelOf: (model: string) => string = shortLabel,
): string {
  const model = agent.tier
    ? DELEGATION_TIER_LABELS[agent.tier]
    : agent.model
      ? labelOf(agent.model)
      : null;
  const effort = agent.effort ? capitalized(agent.effort) : null;
  return [providerName(agent.provider), model, effort].filter(Boolean).join(' · ');
}

export function failedAgentSetBy(agent: FailedStepAgent): string | null {
  return agent.from === 'assigned'
    ? setByText({ assigned: 'agent' })
    : setByText({ agentFrom: agent.from });
}
