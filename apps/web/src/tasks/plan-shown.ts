import { useSyncExternalStore } from 'react';

export interface PlanAsked {
  count: number;
  documentId: string | null;
  body: string | null;
}

const NONE: PlanAsked = { count: 0, documentId: null, body: null };
const asked = new Map<string, PlanAsked>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showPlan(
  conversationId: string,
  documentId: string | null = null,
  body: string | null = null,
): void {
  const count = (asked.get(conversationId)?.count ?? 0) + 1;
  asked.set(conversationId, { count, documentId, body });
  for (const listener of listeners) listener();
}

export function usePlanAsked(conversationId: string): PlanAsked {
  return useSyncExternalStore(subscribe, () => asked.get(conversationId) ?? NONE);
}

export function cardPlanAsked(asked: PlanAsked, loaded: boolean): boolean {
  return !loaded && asked.documentId !== null && asked.body !== null;
}
