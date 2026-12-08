import { useSyncExternalStore } from 'react';

let asked = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showCurrentPlan(): void {
  asked += 1;
  for (const listener of listeners) listener();
}

export function useCurrentPlanAsked(): number {
  return useSyncExternalStore(subscribe, () => asked);
}
