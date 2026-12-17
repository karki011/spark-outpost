import './crew-flows.css';
import { useCallback, useMemo, useState } from 'react';
import type { WorkflowRun, WorkflowStep } from '@spark-outpost/contracts';
import { rememberWorkflowPlace, rememberedWorkflowPlace } from '../sparks-page/sparks-route.ts';
import { WarnIcon } from '../ui/icons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { NewWorkflow } from './NewWorkflow.tsx';
import { useWorkflowRunRequests } from './run-route.ts';
import { useWorkflowRequests } from './workflow-route.ts';
import { RunView } from './RunView.tsx';
import { useCrewSparks } from './spark-lookup.ts';
import { useWorkflow, useWorkflows } from './use-workflows.ts';
import { WorkflowEditor } from './WorkflowEditor.tsx';
import { defaultLibraryFilter } from './WorkflowLibrary.tsx';
import { WorkflowList } from './WorkflowList.tsx';
import { WorkflowsEmpty } from './WorkflowsEmpty.tsx';
import { WorkflowView } from './WorkflowView.tsx';
import { WorkflowWait } from './WorkflowWait.tsx';
import { workflowId } from './workflow-model.ts';
import { suggestWorkflows } from './workflow-suggestions.ts';

type View =
  | { kind: 'list' }
  | { kind: 'new' }
  | { kind: 'draft'; id: string; name: string; steps: WorkflowStep[] }
  | { kind: 'view'; id: string }
  | { kind: 'edit'; id: string }
  | { kind: 'run'; runId: string; seed?: WorkflowRun; from: RunFrom };

type RunFrom = { kind: 'list' } | { kind: 'view' | 'edit'; id: string };

const RUN_BACK: Record<RunFrom['kind'], string> = {
  list: 'Workflows',
  view: 'Back to the workflow',
  edit: 'Back to the workflow',
};

function Problem({ text }: { text: string }) {
  return (
    <p className="wf-problem wf-error" role="alert">
      <WarnIcon />
      <span>
        <b>Couldn’t load</b> · {text}
      </span>
    </p>
  );
}

function startView(): View {
  const place = rememberedWorkflowPlace();
  return place ? { kind: 'edit', id: place.workflowId } : { kind: 'list' };
}

export function WorkflowsPanel() {
  const [filter, update] = useState(defaultLibraryFilter);
  const [view, setView] = useState<View>(startView);
  const list = useWorkflows();
  const crew = useCrewSparks();
  const [focusId, setFocusId] = useState<string | null>(null);
  const file = useWorkflow(view.kind === 'edit' || view.kind === 'view' ? view.id : null);
  const suggestions = useMemo(() => suggestWorkflows(crew.sparks), [crew.sparks]);
  const toList = () => {
    rememberWorkflowPlace(null);
    setView({ kind: 'list' });
  };
  const edit = (id: string) => {
    if (rememberedWorkflowPlace()?.workflowId !== id) {
      rememberWorkflowPlace({ workflowId: id, tab: 'steps' });
    }
    setView({ kind: 'edit', id });
  };
  const leaveView = (id: string) => {
    setFocusId(id);
    setView({ kind: 'list' });
  };
  useWorkflowRunRequests(
    useCallback((runId: string) => setView({ kind: 'run', runId, from: { kind: 'list' } }), []),
  );
  useWorkflowRequests(useCallback((id: string) => setView({ kind: 'edit', id }), []));
  const openRun = (from: RunFrom) => (run: WorkflowRun) =>
    setView({ kind: 'run', runId: run.id, seed: run, from });
  const draft = (name: string, steps: WorkflowStep[]) => {
    const taken = (list.data ?? []).map((workflow) => workflow.id);
    setView({ kind: 'draft', id: workflowId(name, taken), name, steps });
  };

  if (view.kind === 'run') {
    const { from } = view;
    return (
      <div className="wf-panel">
        <RunView
          key={view.runId}
          runId={view.runId}
          {...(view.seed ? { seed: view.seed } : {})}
          sparks={crew.sparks}
          sparkById={crew.byId}
          backLabel={RUN_BACK[from.kind]}
          onBack={() => {
            if (from.kind === 'list') toList();
            else if (from.kind === 'edit') edit(from.id);
            else setView(from);
          }}
        />
      </div>
    );
  }
  if (view.kind === 'draft') {
    return (
      <div className="wf-panel">
        <WorkflowEditor
          key={view.id}
          initial={view}
          baseHash={null}
          sparks={crew.sparks}
          sparkById={crew.byId}
          onClose={toList}
          onOpenRun={openRun({ kind: 'edit', id: view.id })}
        />
      </div>
    );
  }
  if (view.kind === 'edit') {
    return (
      <div className="wf-panel" aria-busy={file.isPending || undefined}>
        {file.error && (
          <>
            <Problem text={file.error.message} />
            <button type="button" className="btn line sm" onClick={toList}>
              Back to workflows
            </button>
          </>
        )}
        {file.isPending && <WorkflowWait onBack={toList} />}
        {file.data && (
          <WorkflowEditor
            key={view.id}
            initial={file.data.workflow}
            baseHash={file.data.hash}
            sparks={crew.sparks}
            sparkById={crew.byId}
            onClose={toList}
            onOpenRun={openRun({ kind: 'edit', id: view.id })}
          />
        )}
      </div>
    );
  }
  if (view.kind === 'view') {
    const { id } = view;
    return (
      <div className="wf-panel" aria-busy={file.isPending || undefined}>
        {file.error && (
          <>
            <Problem text={file.error.message} />
            <button
              type="button"
              className="btn line sm wf-load-back"
              onClick={() => leaveView(id)}
            >
              Back to workflows
            </button>
          </>
        )}
        {file.isPending && <WorkflowWait onBack={() => leaveView(id)} />}
        {file.data && (
          <WorkflowView
            key={id}
            workflow={file.data.workflow}
            problems={list.data?.find((workflow) => workflow.id === id)?.problems ?? 0}
            sparks={crew.sparks}
            sparkById={crew.byId}
            onBack={() => leaveView(id)}
            onEdit={() => edit(id)}
            onOpenRun={openRun({ kind: 'view', id })}
          />
        )}
      </div>
    );
  }
  if (view.kind === 'new') {
    return (
      <div className="wf-panel">
        <NewWorkflow suggestions={suggestions} onCancel={toList} onCreate={draft} />
      </div>
    );
  }
  const loading = list.isPending || crew.loading;
  const error = list.error ?? crew.error;
  return (
    <div className="wf-panel" aria-busy={loading || undefined}>
      {error && <Problem text={error.message} />}
      {loading && !error && (
        <Skeleton shape="cards" rows={3} label="Loading workflows" className="wf-list" />
      )}
      {!loading && !error && list.data?.length === 0 && (
        <WorkflowsEmpty
          sparkCount={crew.sparks.length}
          suggestions={suggestions}
          sparkById={crew.byId}
          onNew={() => setView({ kind: 'new' })}
          onUse={(suggestion) => draft(suggestion.name, suggestion.steps)}
        />
      )}
      {!loading && !error && (list.data?.length ?? 0) > 0 && (
        <WorkflowList
          filter={filter}
          update={update}
          workflows={list.data ?? []}
          sparkById={crew.byId}
          onNew={() => setView({ kind: 'new' })}
          focusId={focusId}
          onOpen={(id) => setView({ kind: 'view', id })}
          onEdit={edit}
          onOpenRun={openRun({ kind: 'list' })}
        />
      )}
    </div>
  );
}
