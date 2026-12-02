import {
  BACKGROUND_QUIET_MS,
  type BackgroundTask,
  type BackgroundTaskState,
} from '@spark-outpost/contracts';
import { formatElapsed } from '../../ui/elapsed.ts';

export const STATE_WORDS: Record<BackgroundTaskState, string> = {
  running: 'Running',
  completed: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
};

const TALLY_WORDS: Record<BackgroundTaskState, string> = {
  running: 'running',
  completed: 'finished',
  failed: 'failed',
  stopped: 'stopped',
};

const TALLY_ORDER: readonly BackgroundTaskState[] = ['running', 'completed', 'failed', 'stopped'];

export function tallyLine(tasks: readonly BackgroundTask[]): string {
  return TALLY_ORDER.flatMap((state) => {
    const count = tasks.filter((task) => task.state === state).length;
    return count > 0 ? [`${count} ${TALLY_WORDS[state]}`] : [];
  }).join(' · ');
}

export function tookLine(task: BackgroundTask): string | null {
  return task.endedAt === undefined ? null : `took ${formatElapsed(task.endedAt - task.startedAt)}`;
}

function shortAge(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export interface Freshness {
  text: string;
  quiet: boolean;
}

export function freshness(quietMs: number | null, running: boolean): Freshness | null {
  if (quietMs === null || !running) return null;
  if (quietMs >= BACKGROUND_QUIET_MS)
    return { text: `No output for ${shortAge(quietMs)}`, quiet: true };
  return { text: `Last output ${shortAge(quietMs)} ago`, quiet: false };
}

export function endLine(task: BackgroundTask): string | null {
  return task.exitCode === undefined ? null : `exit ${task.exitCode}`;
}

const STATUS_ONLY =
  /^Background command ".*" (?:completed|failed|was stopped|stopped)(?: \(exit code -?\d+\))?\.?$/;

export function endSummary(task: BackgroundTask): string | null {
  return task.summary && !STATUS_ONLY.test(task.summary) ? task.summary : null;
}

export function shownCommand(task: BackgroundTask): string | null {
  return task.command && task.command !== task.title ? task.command : null;
}

export function announcement(
  before: ReadonlyMap<string, BackgroundTaskState>,
  tasks: readonly BackgroundTask[],
): string | null {
  const changes = tasks.flatMap((task) => {
    const was = before.get(task.id);
    if (was === task.state) return [];
    if (was === undefined && task.state === 'running') return [`Started ${task.title}`];
    if (task.state === 'running') return [];
    return [`${task.title}: ${STATE_WORDS[task.state].toLowerCase()}`];
  });
  return changes.length > 0 ? `${changes.join('. ')}.` : null;
}

export function shownTasks(
  streamed: readonly BackgroundTask[],
  persisted: readonly BackgroundTask[] | undefined,
  leads: boolean,
): readonly BackgroundTask[] {
  return leads || !persisted?.length ? streamed : persisted;
}
