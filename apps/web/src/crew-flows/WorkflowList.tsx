import './workflow-view.css';
import { useState } from 'react';
import type { WorkflowRun, WorkflowSummary } from '@spark-outpost/contracts';
import { PlusIcon, ResumeIcon, WarnIcon } from '../ui/icons.tsx';
import { LastRun } from './LastRun.tsx';
import { NO_PROJECT_RUN } from './run-model.ts';
import { RunInChats } from './RunInChats.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { StagePreview } from './StagePreview.tsx';
import { useStartWorkflowRun } from './use-workflows.ts';
import { SavedWhenChips } from './WhenChips.tsx';

interface WorkflowListProps {
  workflows: readonly WorkflowSummary[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  focusId: string | null;
  onNew: () => void;
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onOpenRun: (run: WorkflowRun) => void;
}

function plural(total: number, word: string): string {
  return `${total} ${word}${total === 1 ? '' : 's'}`;
}

function WorkflowRow({
  workflow,
  sparkById,
  focusId,
  onOpen,
  onEdit,
  onOpenRun,
}: Omit<WorkflowListProps, 'workflows' | 'onNew'> & { workflow: WorkflowSummary }) {
  const run = useStartWorkflowRun();
  const [picking, setPicking] = useState(false);
  const blocked = workflow.problems > 0;
  const steps = workflow.stages.reduce((total, stage) => total + stage.length, 0);
  return (
    <li className="wf-row">
      <span className="wf-row-main" onClick={() => onOpen(workflow.id)}>
        <button
          type="button"
          className="wf-row-open"
          autoFocus={workflow.id === focusId}
          aria-label={`Open ${workflow.name}`}
        >
          <b>{workflow.name}</b>
        </button>
        <small>
          {plural(steps, 'step')} · {plural(workflow.stages.length, 'stage')}
        </small>
        <StagePreview stages={workflow.stages} sparks={sparkById} />
        <SavedWhenChips workflowId={workflow.id} />
      </span>
      <span className="wf-row-status" role="status">
        {workflow.problems > 0 && (
          <span className="wf-state" data-state="failed">
            <WarnIcon />
            {plural(workflow.problems, 'problem')}
          </span>
        )}
        <LastRun workflowId={workflow.id} name={workflow.name} onOpen={onOpenRun} />
        {run.error && (
          <span className="wf-state" data-state="failed">
            <WarnIcon />
            {run.error.message}
          </span>
        )}
      </span>
      <button
        type="button"
        className="btn line sm"
        aria-label={`Edit ${workflow.name}`}
        onClick={() => onEdit(workflow.id)}
      >
        Edit
      </button>
      <button
        type="button"
        className="btn primary sm"
        aria-label={`Run ${workflow.name}`}
        disabled={blocked || run.isPending}
        title={blocked ? 'Fix its problems in the editor first' : undefined}
        onClick={() => run.mutate({ id: workflow.id }, { onSuccess: onOpenRun })}
      >
        <ResumeIcon />
        Run
      </button>
      <button
        type="button"
        className="btn line sm"
        aria-label={`Run in chats: ${workflow.name}`}
        disabled={blocked}
        title={blocked ? 'Fix its problems in the editor first' : undefined}
        onClick={() => setPicking(true)}
      >
        Run in chats…
      </button>
      {picking && (
        <RunInChats
          workflowId={workflow.id}
          workflowName={workflow.name}
          onClose={() => setPicking(false)}
        />
      )}
    </li>
  );
}

export function WorkflowList({
  workflows,
  sparkById,
  focusId,
  onNew,
  onOpen,
  onEdit,
  onOpenRun,
}: WorkflowListProps) {
  return (
    <div className="wf-list">
      <div className="wf-list-bar">
        <p className="wf-hint">
          {NO_PROJECT_RUN} To work in a project, use Run in chats… and pick a chat linked to it.
        </p>
        <button type="button" className="btn primary sm" onClick={onNew}>
          <PlusIcon />
          New workflow
        </button>
      </div>
      <ul className="wf-rows" aria-label="Workflows">
        {workflows.map((workflow) => (
          <WorkflowRow
            key={workflow.id}
            workflow={workflow}
            sparkById={sparkById}
            focusId={focusId}
            onOpen={onOpen}
            onEdit={onEdit}
            onOpenRun={onOpenRun}
          />
        ))}
      </ul>
    </div>
  );
}
