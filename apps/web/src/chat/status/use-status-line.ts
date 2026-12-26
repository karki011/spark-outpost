import { useEffect, useState, useSyncExternalStore } from 'react';
import { isTerminalRunStatus, type Run, type TerminalRunStatus } from '@spark-outpost/contracts';
import { runSeconds } from '../turns.ts';
import type { PendingEntry, StatusStore } from './status-store.ts';

export const DONE_SHOWN_MS = 8_000;
export const QUIET_MS = 60_000;

export type StatusLine =
  | { kind: 'waiting'; entries: readonly PendingEntry[] }
  | { kind: 'ended'; word: string; elapsed: number | null };

const ENDED_WORDS: Record<TerminalRunStatus, string> = {
  succeeded: 'Done',
  failed: 'Failed',
  cancelled: 'Stopped',
  outcome_unknown: 'Interrupted',
};

interface StatusInput {
  store: StatusStore;
  runs: readonly Run[];
  activeRunId: string | null;
}

function useEndedRun(runs: readonly Run[], activeRunId: string | null): Run | null {
  const [last, setLast] = useState(activeRunId);
  const [ended, setEnded] = useState<string | null>(null);
  if (activeRunId !== last) {
    setLast(activeRunId);
    setEnded(activeRunId === null ? last : null);
  }
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => setEnded(null), DONE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [ended]);
  const run = ended ? runs.find((candidate) => candidate.id === ended) : undefined;
  return run && isTerminalRunStatus(run.status) ? run : null;
}

export function useStatusLine({ store, runs, activeRunId }: StatusInput): StatusLine | null {
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot);
  const ended = useEndedRun(runs, activeRunId);
  if (snapshot.pending.length > 0) return { kind: 'waiting', entries: snapshot.pending };
  if (!ended || !isTerminalRunStatus(ended.status)) return null;
  const seconds = runSeconds(ended);
  return {
    kind: 'ended',
    word: ENDED_WORDS[ended.status],
    elapsed: seconds === null ? null : seconds * 1000,
  };
}

export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

export function useElapsed(ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return elapsed;
}

export function useThrottled(value: string, gapMs: number, state = ''): string {
  const [shown, setShown] = useState({ value: '', state: '' });
  const [lastAt, setLastAt] = useState(0);
  useEffect(() => {
    if (value === shown.value) return;
    const wait = state === shown.state ? Math.max(0, lastAt + gapMs - Date.now()) : 0;
    const timer = setTimeout(() => {
      setShown({ value, state });
      setLastAt(Date.now());
    }, wait);
    return () => clearTimeout(timer);
  }, [value, state, shown, lastAt, gapMs]);
  return shown.value;
}
