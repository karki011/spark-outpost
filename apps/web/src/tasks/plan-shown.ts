import { useSyncExternalStore } from 'react';

const asked = new Map<string, number>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showCurrentPlan(conversationId: string): void {
  asked.set(conversationId, (asked.get(conversationId) ?? 0) + 1);
  for (const listener of listeners) listener();
}

export function useCurrentPlanAsked(conversationId: string): number {
  return useSyncExternalStore(subscribe, () => asked.get(conversationId) ?? 0);
}
