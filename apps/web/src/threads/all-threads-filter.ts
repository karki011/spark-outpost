import { useSyncExternalStore } from 'react';
import type { ThreadStatus } from '@spark-outpost/contracts';

export interface AllThreadsFilter {
  camp: string | null;
  statuses: readonly ThreadStatus[];
}

let current: AllThreadsFilter = { camp: null, statuses: [] };
const listeners = new Set<() => void>();

function publish(next: AllThreadsFilter): void {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAllThreadsFilter(): AllThreadsFilter {
  return useSyncExternalStore(subscribe, () => current);
}

export function chooseCamp(camp: string | null): void {
  publish({ ...current, camp });
}

export function toggledStatuses(
  statuses: readonly ThreadStatus[],
  status: ThreadStatus,
): ThreadStatus[] {
  return statuses.includes(status)
    ? statuses.filter((chosen) => chosen !== status)
    : [...statuses, status];
}

export function toggleStatus(status: ThreadStatus): void {
  publish({ ...current, statuses: toggledStatuses(current.statuses, status) });
}

export function clearStatuses(): void {
  publish({ ...current, statuses: [] });
}
