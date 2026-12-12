import type { CrewMember, WorkflowRunStep } from '@spark-outpost/contracts';
import { useModelLabel } from './AgentFields.tsx';
import { memberAgentLine } from './run-agent-text.ts';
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

function MemberAgent({ member }: { member: CrewMember | undefined }) {
  const labelOf = useModelLabel(member?.provider ?? null);
  const line = memberAgentLine(member, labelOf);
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
                <MemberAgent member={members.find((member) => member.runId === step.runId)} />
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
