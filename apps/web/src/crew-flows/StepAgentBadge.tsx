import { DELEGATION_TIER_LABELS, type WorkflowAgent } from '@spark-outpost/contracts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { agentLine, SOURCE_BADGES, stepAgent } from './agent-choice.ts';
import { useModelLabel } from './AgentFields.tsx';
import type { CrewSpark } from './spark-lookup.ts';

interface StepAgentBadgeProps {
  spark: CrewSpark | undefined;
  workflowAgent: WorkflowAgent | undefined;
  agent: WorkflowAgent | undefined;
  nested: boolean;
}

export function StepAgentBadge({ spark, workflowAgent, agent, nested }: StepAgentBadgeProps) {
  const { agents: custom } = useCustomAgents();
  const shown = stepAgent(nested ? undefined : spark, workflowAgent, agent);
  const modelLabel = useModelLabel(shown.provider);
  if (nested && !agent) return null;
  const tier = shown.tier ? DELEGATION_TIER_LABELS[shown.tier] : null;
  const line = agentLine({ ...shown, model: shown.model && modelLabel(shown.model) }, custom, tier);
  return (
    <span className="wf-step-agent-badge" data-source={shown.source}>
      <span className="wf-step-agent-line">{line}</span>
      <span className="wf-tag">{nested ? 'Outer step wins' : SOURCE_BADGES[shown.source]}</span>
    </span>
  );
}
