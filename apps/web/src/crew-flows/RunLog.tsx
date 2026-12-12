import './crew-flows.css';
import './run-view.css';
import './workflow-view.css';
import { useMemo, useState } from 'react';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import { WarnIcon } from '../ui/icons.tsx';
import {
  ALL,
  chosenStatus,
  runLogWords,
  STATE_CHOICES,
  workflowChoices,
  type RunLogRow,
} from './run-log-model.ts';
import { isLive } from './run-model.ts';
import { RunState } from './RunState.tsx';
import { RunView } from './RunView.tsx';
import { useCrewSparks } from './spark-lookup.ts';
import { useNow, useRunLog } from './use-workflow-runs.ts';
import { useWorkflows } from './use-workflows.ts';

interface RunLogListProps {
  rows: readonly RunLogRow[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  workflows: readonly PickerChoice[];
  workflow: string;
  state: string;
  focusId: string | null;
  now: number;
  onWorkflow: (id: string) => void;
  onState: (id: string) => void;
  onMore: () => void;
  onOpen: (run: WorkflowRun) => void;
}

export function RunLogList(props: RunLogListProps) {
  const { rows, loading, error, now } = props;
  const filtered = props.workflow !== ALL || props.state !== ALL;
  return (
    <div className="wf-log" aria-busy={loading || undefined}>
      <div className="wf-log-filters" role="group" aria-label="Filter runs">
        <p className="wf-hint">
          Every workflow run and Spark job, wherever it started, newest first. Test runs and pull
          request reviews are not listed.
        </p>
        <ChoicePicker
          label="Workflow"
          showNote={false}
          choices={props.workflows}
          value={props.workflow}
          onChange={props.onWorkflow}
        />
        <ChoicePicker
          label="State"
          showNote={false}
          choices={STATE_CHOICES}
          value={props.state}
          onChange={props.onState}
        />
      </div>
      {error !== null && (
        <p className="wf-problem wf-error" role="alert">
          <WarnIcon />
          <span>
            <b>Couldn’t load the runs</b> · {error}
          </span>
        </p>
      )}
      {!loading && error === null && rows.length === 0 && (
        <p className="wf-hint" role="status">
          {filtered
            ? 'No runs match these filters.'
            : 'Nothing has run yet. Runs from the Run button, schedules, triggers, chats and agents show here.'}
        </p>
      )}
      <ul className="wf-runs-list" aria-label="Runs">
        {rows.map((row) => {
          const words = runLogWords(row, now);
          return (
            <li key={row.run.id}>
              <button
                type="button"
                className="wf-runs-row"
                autoFocus={row.run.id === props.focusId}
                aria-label={`Open the run of ${words.name} from ${words.when}`}
                onClick={() => props.onOpen(row.run)}
              >
                <span className="wf-log-name">{words.name}</span>
                <span className="wf-runs-how">{words.startedBy}</span>
                <span className="wf-log-where">{words.where}</span>
                <RunState status={row.run.status} />
                <span className="wf-runs-end">
                  <span>{words.when}</span>
                  <span>{words.took}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {props.hasMore && (
        <button
          type="button"
          className="btn line sm wf-log-more"
          disabled={props.loadingMore}
          aria-busy={props.loadingMore}
          onClick={props.onMore}
        >
          Show older runs
        </button>
      )}
    </div>
  );
}

export function RunLog() {
  const [workflow, setWorkflow] = useState(ALL);
  const [state, setState] = useState(ALL);
  const [open, setOpen] = useState<WorkflowRun | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const crew = useCrewSparks();
  const workflows = useWorkflows();
  const log = useRunLog(workflow === ALL ? null : workflow, chosenStatus(state));
  const rows = useMemo(() => (log.data?.pages ?? []).flatMap((page) => page.rows), [log.data]);
  const now = useNow(open === null && rows.some((row) => isLive(row.run)));
  const choices = useMemo(() => workflowChoices(workflows.data ?? []), [workflows.data]);

  if (open !== null) {
    return (
      <div className="wf-panel" role="tabpanel" aria-label="Runs">
        <RunView
          key={open.id}
          runId={open.id}
          seed={open}
          sparks={crew.sparks}
          sparkById={crew.byId}
          backLabel="Runs"
          onBack={() => {
            setFocusId(open.id);
            setOpen(null);
          }}
        />
      </div>
    );
  }
  return (
    <div className="wf-panel" role="tabpanel" aria-label="Runs">
      <RunLogList
        rows={rows}
        loading={log.isPending}
        error={log.error?.message ?? null}
        hasMore={log.hasNextPage}
        loadingMore={log.isFetchingNextPage}
        workflows={choices}
        workflow={workflow}
        state={state}
        focusId={focusId}
        now={now}
        onWorkflow={setWorkflow}
        onState={setState}
        onMore={() => void log.fetchNextPage()}
        onOpen={setOpen}
      />
    </div>
  );
}
