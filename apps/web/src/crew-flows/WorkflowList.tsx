import './workflow-view.css';
import { useState } from 'react';
import type { WorkflowRun, WorkflowSummary } from '@spark-outpost/contracts';
import {
  LibraryControls,
  useLibrary,
  defaultLibraryFilter,
  type LibraryFilter,
} from './WorkflowLibrary.tsx';
import { openRunHistory } from '../sparks-page/sparks-route.ts';
import { ClockIcon, PlusIcon, ResumeIcon, WarnIcon } from '../ui/icons.tsx';
import { LastRun } from './LastRun.tsx';
import { NO_PROJECT_RUN } from './run-model.ts';
import { RunInChats } from './RunInChats.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { StagePreview } from './StagePreview.tsx';
import { useStartWorkflowRun } from './use-workflows.ts';
import { SavedWhenChips } from './WhenChips.tsx';

interface WorkflowListProps {
  filter: LibraryFilter;
  update: (value: LibraryFilter) => void;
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
  active,
  select,
  sparkById,
  focusId,
  onOpen,
  onEdit,
  onOpenRun,
}: Omit<WorkflowListProps, 'workflows' | 'onNew' | 'filter' | 'update'> & {
  workflow: WorkflowSummary;
  active: boolean;
  select: () => void;
}) {
  const run = useStartWorkflowRun();
  const [picking, setPicking] = useState(false);
  const blocked = workflow.problems > 0;
  const steps = workflow.stages.reduce((total, stage) => total + stage.length, 0);
  return (
    <li className="wf-row" data-selected={active}>
      <span className="wf-row-main">
        <button
          type="button"
          className="wf-row-open"
          onClick={() => {
            select();
            onOpen(workflow.id);
          }}
          autoFocus={workflow.id === focusId}
          aria-label={`Open ${workflow.name}`}
        >
          <b>{workflow.name}</b>
        </button>
        <small>
          {plural(steps, 'step')} · {plural(workflow.stages.length, 'stage')}
        </small>

        <SavedWhenChips workflowId={workflow.id} />
      </span>
      <button
        type="button"
        className="wf-library-preview"
        aria-expanded={active}
        aria-label={`Preview ${workflow.name}`}
        onClick={select}
      >
        <StagePreview stages={workflow.stages} sparks={sparkById} />
      </button>

      {workflow.problems > 0 && (
        <span className="wf-state" data-state="failed">
          <WarnIcon />
          {plural(workflow.problems, 'problem')}
        </span>
      )}
      {active && (
        <div className="wf-actions">
          <button
            type="button"
            className="btn ghost sm"
            aria-label={`History for ${workflow.name}`}
            onClick={() => openRunHistory({ workflowId: workflow.id })}
          >
            <ClockIcon />
            History
          </button>
          <LastRun workflowId={workflow.id} name={workflow.name} onOpen={onOpenRun} />
          {run.error && (
            <span className="wf-state" data-state="failed">
              <WarnIcon />
              {run.error.message}
            </span>
          )}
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
        </div>
      )}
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
  filter,
  update,
  sparkById,
  focusId,
  onNew,
  onOpen,
  onEdit,
  onOpenRun,
}: WorkflowListProps) {
  const { shown, active, ready } = useLibrary(workflows, sparkById, filter);
  return (
    <div className="wf-list">
      <div className="wf-list-bar">
        <LibraryControls filter={filter} update={update} ready={ready} />
        <button type="button" className="btn primary sm" onClick={onNew}>
          <PlusIcon />
          New workflow
        </button>
      </div>
      <p className="wf-hint">{NO_PROJECT_RUN} Use Run in chats… to pick one or more camp chats.</p>
      {shown.length === 0 && (
        <p role="status">
          No matching workflows.{' '}
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => update(defaultLibraryFilter)}
          >
            Clear filters
          </button>
        </p>
      )}
      <ul className="wf-rows" aria-label="Workflows">
        {shown.map((workflow) => (
          <WorkflowRow
            key={workflow.id}
            active={workflow === active}
            select={() => update({ ...filter, selected: workflow.id })}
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
