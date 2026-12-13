import { DELEGATION_TIER_LABELS, type WorkflowAgent } from '@spark-outpost/contracts';
import { useCustomAgents } from '../api/custom-agents.ts';
import {
  agentLine,
  modeSourceApart,
  modeSourceTag,
  ownSource,
  sourceWord,
  stepAgent,
  type RunStepAgent,
} from './agent-choice.ts';
import { MODE_FROM_CHAT, modeWords } from './agent-words.ts';
import { useModeLabel, useModelLabel } from './AgentFields.tsx';
import type { CrewSpark } from './spark-lookup.ts';

export function useStepAgentLine(resolved: RunStepAgent): string {
  const { agents: custom } = useCustomAgents();
  const modelLabel = useModelLabel(resolved.provider);
  const modeLabel = useModeLabel(resolved.provider);
  const tier = resolved.tier ? DELEGATION_TIER_LABELS[resolved.tier] : null;
  const model = resolved.model && modelLabel(resolved.model);
  const agent = agentLine({ ...resolved, model }, custom, tier);
  const mode = resolved.agentMode ? modeWords(modeLabel(resolved.agentMode)) : MODE_FROM_CHAT;
  return `${agent} · ${mode}`;
}

export function StepAgentTags({ resolved }: { resolved: RunStepAgent }) {
  const apart = modeSourceApart(resolved);
  return (
    <>
      <span className="wf-tag">{sourceWord(ownSource(resolved))}</span>
      {apart && <span className="wf-tag">{modeSourceTag(apart)}</span>}
    </>
  );
}

interface StepAgentBadgeProps {
  spark: CrewSpark | undefined;
  workflowAgent: WorkflowAgent | undefined;
  agent: WorkflowAgent | undefined;
  nested: boolean;
}

export function StepAgentBadge({ spark, workflowAgent, agent, nested }: StepAgentBadgeProps) {
  const shown = stepAgent(nested ? undefined : spark, workflowAgent, agent);
  const line = useStepAgentLine(shown);
  if (nested && !agent) return null;
  return (
    <span className="wf-step-agent-badge" data-source={shown.source}>
      <span className="wf-step-agent-line">{line}</span>
      {nested ? (
        <span className="wf-tag">Outer step wins</span>
      ) : (
        <StepAgentTags resolved={shown} />
      )}
    </span>
  );
}
