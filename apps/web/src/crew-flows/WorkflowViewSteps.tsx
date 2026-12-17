import { useId, useState } from 'react';
import type { Workflow, WorkflowStep } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { SparkDot } from './StagePreview.tsx';
import { StepAgentBadge } from './StepAgentBadge.tsx';
import { afterLabel } from './workflow-model.ts';
import { failureWords } from './workflow-view-model.ts';

const SHORT_PROMPT = 160;

function isShort(prompt: string): boolean {
  return prompt.length <= SHORT_PROMPT && !prompt.includes('\n');
}

function StepPrompt({ name, prompt }: { name: string; prompt: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const text = prompt.trim();
  if (text === '') return <small>No extra instructions</small>;
  if (isShort(text)) return <span className="wf-view-prompt">{text}</span>;
  const action = open ? 'Hide instructions' : 'Show instructions';
  return (
    <>
      <span id={id} className={open ? 'wf-view-prompt' : 'wf-view-prompt clipped'}>
        {text}
      </span>
      <button
        type="button"
        className="btn ghost xs wf-view-more"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${action} for ${name}`}
        onClick={() => setOpen(!open)}
      >
        <ChevronIcon />
        {action}
      </button>
    </>
  );
}

interface WorkflowViewStepsProps {
  workflow: Workflow;
  labels: ReadonlyMap<string, string>;
  sparkById: ReadonlyMap<string, CrewSpark>;
}

export function WorkflowViewSteps({ workflow, labels, sparkById }: WorkflowViewStepsProps) {
  const name = (step: WorkflowStep) => labels.get(step.id) ?? step.id;
  return (
    <ol className="wf-view-steps" aria-label="Steps">
      {workflow.steps.map((step) => (
        <li key={step.id}>
          <SparkDot
            spark={sparkById.get(step.sparkId ?? '')}
            workflow={step.workflowId !== undefined}
            size={24}
          />
          <span className="wf-view-step">
            <b>{name(step)}</b>
            <small>
              {afterLabel(workflow.steps, step.id, labels)} · {failureWords(step)}
            </small>
            <StepAgentBadge
              spark={sparkById.get(step.sparkId ?? '')}
              workflowAgent={workflow.agent}
              agent={step.agent}
              nested={step.workflowId !== undefined}
            />
            <StepPrompt name={name(step)} prompt={step.prompt} />
          </span>
        </li>
      ))}
    </ol>
  );
}
