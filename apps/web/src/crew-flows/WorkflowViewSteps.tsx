import { useId, useState } from 'react';
import type { Workflow, WorkflowStep } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { SparkDot } from './StagePreview.tsx';
import { StepAgentBadge } from './StepAgentBadge.tsx';
import { afterLabel } from './workflow-model.ts';
import { failureWords } from './workflow-view-model.ts';

const NO_PROMPT = 'No extra instructions';

interface StepRowProps {
  workflow: Workflow;
  step: WorkflowStep;
  name: string;
  order: string;
  spark: CrewSpark | undefined;
  open: boolean;
  onToggle: () => void;
}

function StepRow({ workflow, step, name, order, spark, open, onToggle }: StepRowProps) {
  const detailId = useId();
  const peekId = useId();
  const prompt = step.prompt.trimEnd().replace(/^(?:[ \t\r]*\n)+/, '');
  const peek = prompt.trim();
  return (
    <li className={open ? 'wf-view-item open' : 'wf-view-item'}>
      <button
        type="button"
        className="wf-view-head"
        aria-expanded={open}
        aria-controls={detailId}
        aria-label={`${name}. ${order}`}
        aria-describedby={open ? undefined : peekId}
        onClick={onToggle}
      >
        <ChevronIcon />
        <SparkDot spark={spark} workflow={step.workflowId !== undefined} size={24} />
        <span className="wf-view-step">
          <b>{name}</b>
          <small>{order}</small>
          {!open && (
            <small id={peekId} className="wf-view-peek">
              {peek === '' ? NO_PROMPT : peek}
            </small>
          )}
        </span>
      </button>
      {open && (
        <div id={detailId} className="wf-view-detail" role="group" aria-label={`${name} details`}>
          <StepAgentBadge
            spark={spark}
            workflowAgent={workflow.agent}
            agent={step.agent}
            nested={step.workflowId !== undefined}
          />
          {peek === '' ? (
            <small>{NO_PROMPT}</small>
          ) : (
            <span className="wf-view-prompt">{prompt}</span>
          )}
        </div>
      )}
    </li>
  );
}

function rowKeys(steps: readonly WorkflowStep[]): string[] {
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const nth = seen.get(step.id) ?? 0;
    seen.set(step.id, nth + 1);
    return JSON.stringify([step.id, nth]);
  });
}

interface WorkflowViewStepsProps {
  workflow: Workflow;
  labels: ReadonlyMap<string, string>;
  sparkById: ReadonlyMap<string, CrewSpark>;
}

export function WorkflowViewSteps({ workflow, labels, sparkById }: WorkflowViewStepsProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { steps } = workflow;
  const keys = rowKeys(steps);
  const allOpen = steps.length > 0 && keys.every((key) => open.has(key));
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };
  return (
    <>
      <div className="wf-history-heading">
        <h3>Steps</h3>
        {steps.length > 1 && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => setOpen(new Set(allOpen ? [] : keys))}
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      <ol className="wf-view-steps" aria-label="Steps">
        {steps.map((step, index) => (
          <StepRow
            key={keys[index]}
            workflow={workflow}
            step={step}
            name={labels.get(step.id) ?? step.id}
            order={`${afterLabel(steps, step.id, labels)} · ${failureWords(step)}`}
            spark={sparkById.get(step.sparkId ?? '')}
            open={open.has(keys[index] ?? '')}
            onToggle={() => toggle(keys[index] ?? '')}
          />
        ))}
      </ol>
    </>
  );
}
