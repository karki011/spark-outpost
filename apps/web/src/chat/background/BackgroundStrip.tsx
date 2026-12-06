import { useLiveHead } from '../status/status-context.ts';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { BackgroundTask, BackgroundTaskState } from '@spark-outpost/contracts';
import { api } from '../../api/client.ts';
import { ChevronIcon, StrokeIcon } from '../../ui/icons.tsx';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { usePaneId } from '../split/chat-pane.ts';
import { BackgroundTaskRow } from './BackgroundTaskRow.tsx';
import { announcement, tallyLine } from './task-view.ts';
import './background-strip.css';

const LAYERS_PATH = 'M12 3 21 8l-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5';

function useAnnouncement(tasks: readonly BackgroundTask[]): string {
  const seen = useRef<ReadonlyMap<string, BackgroundTaskState> | null>(null);
  const [said, setSaid] = useState('');
  useEffect(() => {
    const before = seen.current;
    seen.current = new Map(tasks.map((task) => [task.id, task.state]));
    if (before === null) return;
    const line = announcement(before, tasks);
    if (line) setSaid(line);
  }, [tasks]);
  return said;
}

function StopAll({ runId }: { runId: string }) {
  const stop = useMutation({ mutationFn: () => api.cancelRun(runId) });
  return (
    <>
      <button
        type="button"
        className="btn xs ghost"
        disabled={stop.isPending}
        onClick={() => stop.mutate()}
      >
        {stop.isPending ? 'Stopping…' : 'Stop all'}
      </button>
      {stop.error && (
        <span className="bgt-error" role="alert">
          Couldn't stop: {stop.error.message}
        </span>
      )}
    </>
  );
}

export function BackgroundStrip({
  runId,
  tasks,
  working,
  liveHead = false,
}: {
  runId: string;
  tasks: readonly BackgroundTask[];
  working: boolean;
  liveHead?: boolean;
}) {
  const said = useAnnouncement(tasks);
  if (tasks.length === 0) return null;
  return (
    <StripBody runId={runId} tasks={tasks} working={working} said={said} liveHead={liveHead} />
  );
}

function StripBody({
  runId,
  tasks,
  working,
  said,
  liveHead,
}: {
  runId: string;
  tasks: readonly BackgroundTask[];
  working: boolean;
  said: string;
  liveHead: boolean;
}) {
  const headRef = useLiveHead(liveHead ? runId : null);
  const { remote } = useRemoteClient();
  const [open, setOpen] = useState(false);
  const rowsId = usePaneId(`bgt-rows-${runId}`);
  return (
    <section className="bgt" aria-label="Background tasks" ref={headRef}>
      <div className="bgt-head">
        <button
          type="button"
          className="bgt-toggle bgt-head-toggle"
          aria-expanded={open}
          aria-controls={rowsId}
          onClick={() => setOpen((shown) => !shown)}
        >
          <StrokeIcon path={LAYERS_PATH} />
          <span className="bgt-head-title">
            {working ? 'Working in the background' : 'Background work'}
          </span>
          <span className="bgt-tally">{tallyLine(tasks)}</span>
          <span className={`bgt-chev${open ? ' open' : ''}`}>
            <ChevronIcon />
          </span>
        </button>
        {working && (
          <span className="bgt-head-end">
            <StopAll runId={runId} />
          </span>
        )}
      </div>
      <ul className="bgt-rows" id={rowsId} hidden={!open}>
        {open &&
          tasks.map((task) => (
            <BackgroundTaskRow key={task.id} runId={runId} task={task} remote={remote} />
          ))}
      </ul>
      <span className="sr-only" role="status">
        {said}
      </span>
    </section>
  );
}
