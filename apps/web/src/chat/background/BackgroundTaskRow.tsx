import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  BACKGROUND_POLL_MS,
  type BackgroundOutput,
  type BackgroundTask,
} from '@spark-outpost/contracts';
import { backgroundTaskKeys, createBackgroundTasksApi } from '../../api/background-tasks.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { ChevronIcon, ClockIcon } from '../../ui/icons.tsx';
import { LiveElapsed } from '../../ui/LiveElapsed.tsx';
import { hostWords } from '../../desktop/host-words.ts';
import { usePaneId } from '../split/chat-pane.ts';
import { TaskStatus } from './TaskStatus.tsx';
import { endLine, endSummary, freshness, shownCommand, tookLine } from './task-view.ts';

interface RowProps {
  runId: string;
  task: BackgroundTask;
  remote: boolean;
}

function SummaryLine({ output, running }: { output: BackgroundOutput; running: boolean }) {
  const fresh = freshness(output.quietMs, running);
  const { summary } = output;
  const share = summary?.total ? Math.min(100, ((summary.done ?? 0) / summary.total) * 100) : null;
  return (
    <div className="bgt-line">
      {summary && <span className="bgt-summary">{summary.text}</span>}
      {share !== null && (
        <span className="bgt-bar" aria-hidden="true">
          <i style={{ width: `${share}%` }} />
        </span>
      )}
      {fresh && (
        <span className={fresh.quiet ? 'bgt-quiet' : 'bgt-fresh'}>
          {fresh.quiet && <ClockIcon />}
          {fresh.text}
        </span>
      )}
    </div>
  );
}

function OutputTail({ output, running }: { output: BackgroundOutput; running: boolean }) {
  if (output.lines.length === 0) return <p className="bgt-note">No output yet.</p>;
  const caption = running
    ? `Last ${output.lines.length} lines · updates every ${BACKGROUND_POLL_MS / 1000} s`
    : 'Last lines · final';
  return (
    <div className="bgt-tail">
      <div className="bgt-tail-lines">
        {output.lines.map((line, index) => (
          <div key={index}>{line || ' '}</div>
        ))}
      </div>
      <div className="bgt-tail-cap">{caption}</div>
    </div>
  );
}

function TaskOutput({
  runId,
  task,
  running,
}: {
  runId: string;
  task: BackgroundTask;
  running: boolean;
}) {
  const backgroundTasksApi = usePlaceApi(createBackgroundTasksApi);
  const output = useQuery({
    queryKey: backgroundTaskKeys.output(runId, task.id),
    queryFn: ({ signal }) => backgroundTasksApi.output(runId, task.id, signal),
    refetchInterval: running ? BACKGROUND_POLL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const wasRunning = useRef(running);
  const { refetch } = output;
  useEffect(() => {
    if (wasRunning.current && !running) void refetch();
    wasRunning.current = running;
  }, [running, refetch]);
  if (output.data) {
    return (
      <>
        <SummaryLine output={output.data} running={running} />
        <OutputTail output={output.data} running={running} />
        {running && output.data.quietMs !== null && freshness(output.data.quietMs, true)?.quiet && (
          <p className="bgt-note">Still running. Spark never stops a task for being quiet.</p>
        )}
      </>
    );
  }
  return (
    <p className="bgt-note">{output.isPending ? 'Reading the output…' : 'No output to show.'}</p>
  );
}

function StopTask({ runId, task }: { runId: string; task: BackgroundTask }) {
  const backgroundTasksApi = usePlaceApi(createBackgroundTasksApi);
  const stop = useMutation({ mutationFn: () => backgroundTasksApi.stop(runId, task.id) });
  return (
    <div className="bgt-acts">
      <button
        type="button"
        className="btn xs line"
        disabled={stop.isPending}
        onClick={() => stop.mutate()}
      >
        {stop.isPending ? 'Stopping…' : 'Stop'}
      </button>
      {stop.error && (
        <span className="bgt-error" role="alert">
          Couldn't stop: {stop.error.message}
        </span>
      )}
    </div>
  );
}

export function BackgroundTaskRow({ runId, task, remote }: RowProps) {
  const [open, setOpen] = useState(false);
  const regionId = usePaneId(`bgt-${runId}-${task.id}`);
  const running = task.state === 'running';
  const command = shownCommand(task);
  const took = tookLine(task);
  const ended = endLine(task);
  const summary = endSummary(task);
  return (
    <li className="bgt-row" data-state={task.state}>
      <button
        type="button"
        className="bgt-toggle"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((shown) => !shown)}
      >
        <TaskStatus state={task.state} />
        <span className="bgt-title" title={task.title}>
          {task.title}
        </span>
        <span className="bgt-time">{running ? <LiveElapsed since={task.startedAt} /> : took}</span>
        <span className={open ? 'bgt-chev open' : 'bgt-chev'}>
          <ChevronIcon />
        </span>
      </button>
      {summary && (
        <div className="bgt-line">
          <span className="bgt-summary">{summary}</span>
        </div>
      )}
      {(command || ended) && (
        <div className="bgt-line">
          {command && (
            <code className="bgt-command" title={command}>
              {command}
            </code>
          )}
          {ended && <span className="bgt-fresh">{ended}</span>}
        </div>
      )}
      <div id={regionId} className="bgt-detail" hidden={!open}>
        {open && !remote && task.hasOutput && (
          <TaskOutput runId={runId} task={task} running={running} />
        )}
        {open && !remote && !task.hasOutput && (
          <p className="bgt-note">The agent didn't name an output file for this task.</p>
        )}
        {open && remote && <p className="bgt-note">Output stays on your {hostWords().computer}.</p>}
        {open && running && task.canStop && !remote && <StopTask runId={runId} task={task} />}
      </div>
    </li>
  );
}
