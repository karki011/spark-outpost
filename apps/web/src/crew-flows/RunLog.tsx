import './crew-flows.css';
import './run-view.css';
import './workflow-view.css';
import './run-log.css';
import { useMemo, useState } from 'react';
import type { HistoryFilter } from '../sparks-page/sparks-route.ts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import { SparkDot } from './StagePreview.tsx';
import {
  workflowRunKindSchema,
  workflowRunSourceSchema,
  type WorkflowRunLogQuery,
} from '@spark-outpost/contracts';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import { WarnIcon } from '../ui/icons.tsx';
import {
  ALL,
  KIND_CHOICES,
  SOURCE_CHOICES,
  KIND_WORDS,
  chosenStatus,
  runLogWords,
  STATE_CHOICES,
  workflowChoices,
  type RunLogRow,
} from './run-log-model.ts';
import { isLive } from './run-model.ts';
import { RunState } from './RunState.tsx';
import { RunView } from './RunView.tsx';
import { sparkChoices, useCrewSparks, type CrewSpark } from './spark-lookup.ts';
import { useNow, useRunLog } from './use-workflow-runs.ts';
import { useWorkflows } from './use-workflows.ts';

interface RunLogListProps {
  rows: readonly RunLogRow[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  workflows: readonly PickerChoice[];
  remote: boolean;
  filters: WorkflowRunLogQuery;
  sparks: readonly CrewSpark[];
  onFilter: (filters: WorkflowRunLogQuery) => void;
  focusId: string | null;
  now: number;
  onMore: () => void;
  onOpen: (row: RunLogRow) => void;
}

export function RunLogList(props: RunLogListProps) {
  const { rows, loading, error, now } = props;
  const { filters, onFilter, sparks } = props;
  const filtered = Object.values(filters).some(Boolean);
  const byId = useMemo(() => new Map(sparks.map((s) => [s.id, s])), [sparks]);
  const people = useMemo(
    () => [{ id: ALL, label: 'All Sparks' }, ...sparkChoices(sparks)],
    [sparks],
  );
  return (
    <div className="wf-log" aria-busy={loading || undefined}>
      <div className="wf-log-filters" role="group" aria-label="Filter runs">
        <input
          className="wf-history-search"
          aria-label="Search runs"
          type="search"
          placeholder="Find a workflow, chat, camp or PR"
          maxLength={200}
          value={filters.q ?? ''}
          onChange={(event) => onFilter({ ...filters, q: event.target.value || undefined })}
        />
        <ChoicePicker
          label="Spark"
          showNote={false}
          choices={people}
          value={filters.sparkId ?? ALL}
          placeholder="Unavailable Spark"
          onChange={(id) => onFilter({ ...filters, sparkId: id === ALL ? undefined : id })}
        />
        <ChoicePicker
          label="Workflow"
          showNote={false}
          choices={props.workflows}
          value={filters.workflow ?? ALL}
          placeholder="Unavailable workflow"
          onChange={(id) => onFilter({ ...filters, workflow: id === ALL ? undefined : id })}
        />
        <ChoicePicker
          label="State"
          showNote={false}
          choices={STATE_CHOICES}
          value={filters.status ?? ALL}
          onChange={(id) => onFilter({ ...filters, status: chosenStatus(id) ?? undefined })}
        />
        <ChoicePicker
          label="Type"
          showNote={false}
          choices={props.remote ? KIND_CHOICES.filter(({ id }) => id !== 'review') : KIND_CHOICES}
          value={filters.kind ?? ALL}
          onChange={(id) =>
            onFilter({ ...filters, kind: workflowRunKindSchema.safeParse(id).data })
          }
        />
        <ChoicePicker
          label="Source"
          showNote={false}
          choices={
            props.remote
              ? SOURCE_CHOICES.filter(({ id }) => !id.startsWith('github_'))
              : SOURCE_CHOICES
          }
          value={filters.source ?? ALL}
          onChange={(id) =>
            onFilter({ ...filters, source: workflowRunSourceSchema.safeParse(id).data })
          }
        />
        {filtered && (
          <button className="btn ghost sm" type="button" onClick={() => onFilter({})}>
            Clear filters
          </button>
        )}
      </div>
      {loading && <Skeleton shape="list" rows={4} label="Loading runs" />}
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
                onClick={() => props.onOpen(row)}
              >
                <span className="wf-history-faces" aria-hidden="true">
                  {Array.from(new Set(row.run.steps.map((s) => s.sparkId)))
                    .slice(0, 3)
                    .map((id) => (
                      <SparkDot key={id} spark={byId.get(id)} size={21} />
                    ))}
                </span>
                <span className="wf-log-name" title={words.name}>
                  {words.name}
                  {row.run.kind !== 'run' && <small>{KIND_WORDS[row.run.kind]}</small>}
                </span>
                <span className="wf-runs-how">{words.startedBy}</span>
                <span className="wf-log-where" title={words.where}>
                  {words.where}
                </span>
                <RunState status={row.run.status} usageWaitUntil={row.run.usageWaitUntil} />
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

export function RunLog({ initialFilter }: { initialFilter?: HistoryFilter | undefined } = {}) {
  const [filters, setFilters] = useState<WorkflowRunLogQuery>({
    workflow: initialFilter?.workflowId,
    sparkId: initialFilter?.sparkId,
  });
  const q = useDebouncedValue(filters.q?.trim() || undefined, 250);
  const [open, setOpen] = useState<RunLogRow | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const { remote } = useRemoteClient();
  const crew = useCrewSparks();
  const workflows = useWorkflows();
  const log = useRunLog({ ...filters, q });
  const rows = useMemo(() => (log.data?.pages ?? []).flatMap((page) => page.rows), [log.data]);
  const now = useNow(open === null && rows.some((row) => isLive(row.run)));
  const choices = useMemo(() => workflowChoices(workflows.data ?? []), [workflows.data]);

  if (open !== null) {
    return (
      <div className="wf-panel" role="tabpanel" aria-label="Runs">
        <RunView
          key={open.run.id}
          runId={open.run.id}
          seed={open.run}
          record={open}
          sparks={crew.sparks}
          sparkById={crew.byId}
          backLabel="Runs"
          onBack={() => {
            setFocusId(open.run.id);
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
        remote={remote}
        filters={filters}
        sparks={crew.sparks}
        focusId={focusId}
        now={now}
        onFilter={(next) => {
          setFocusId(null);
          setFilters(next);
        }}
        onMore={() => void log.fetchNextPage()}
        onOpen={setOpen}
      />
    </div>
  );
}
