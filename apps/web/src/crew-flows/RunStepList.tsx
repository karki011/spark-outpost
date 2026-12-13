import type { CrewMember, FailedStepAgent, WorkflowRunStep } from '@spark-outpost/contracts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { useSparkModeText } from '../crew/spark-settings-text.ts';
import { useModelLabel } from './AgentFields.tsx';
import { failedAgentLine, memberAgentLine } from './run-agent-text.ts';
import { stepElapsed } from './run-model.ts';
import { RunStepState } from './RunState.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { SparkDot } from './StagePreview.tsx';

interface RunStepListProps {
  members: readonly CrewMember[];
  steps: readonly WorkflowRunStep[];
  labels: ReadonlyMap<string, string>;
  sparkById: ReadonlyMap<string, CrewSpark>;
  asking: ReadonlySet<string>;
  selected: string | null;
  now: number;
  onSelect: (stepId: string) => void;
}

function MemberAgent({
  member,
  failed,
}: {
  member: CrewMember | undefined;
  failed: FailedStepAgent | null;
}) {
  const labelOf = useModelLabel(member?.provider ?? failed?.provider ?? null);
  const mode = useSparkModeText(member?.provider ?? '', member?.spark);
  const { agents: custom } = useCustomAgents(failed?.acpAgentId !== undefined);
  const line = member
    ? memberAgentLine(member, labelOf, mode)
    : failed
      ? failedAgentLine(failed, custom, labelOf)
      : null;
  return line ? <small>{line}</small> : null;
}

export function RunStepList({
  members,
  steps,
  labels,
  sparkById,
  asking,
  selected,
  now,
  onSelect,
}: RunStepListProps) {
  return (
    <ul className="wf-run-steps" aria-label="All steps">
      {steps.map((step) => {
        const elapsed = stepElapsed(step, now);
        return (
          <li key={step.stepId}>
            <button
              type="button"
              className="wf-run-step"
              aria-current={selected === step.stepId ? 'true' : undefined}
              onClick={() => onSelect(step.stepId)}
            >
              <SparkDot spark={sparkById.get(step.sparkId)} size={22} />
              <span className="wf-run-step-name">
                {labels.get(step.stepId) ?? step.stepId}
                <MemberAgent
                  member={members.find((member) => member.runId === step.runId)}
                  failed={step.failedAgent ?? null}
                />
              </span>
              {elapsed && <span className="wf-run-step-time">{elapsed}</span>}
              <RunStepState
                state={step.state}
                outcome={step.outcome}
                asking={asking.has(step.stepId)}
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
