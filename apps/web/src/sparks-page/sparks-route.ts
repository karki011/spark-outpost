import { useEffect } from 'react';

export type SparksPageTab = 'crew' | 'workflows' | 'runs';

export interface SparksPageRequest {
  sparkId: string | null;
  tab: SparksPageTab;
  builder?: boolean;
  memory?: boolean;
  history?: HistoryFilter;
}

let pending: SparksPageRequest | null = null;
const listeners = new Set<() => void>();
const appOpeners = new Set<() => void>();

function ask(request: SparksPageRequest): void {
  pending = request;
  appOpeners.forEach((open) => open());
  listeners.forEach((listener) => listener());
}

export function openSparksPage(sparkId: string | null = null, tab: SparksPageTab = 'crew'): void {
  ask({ sparkId, tab });
}

export interface HistoryFilter {
  sparkId?: string;
  workflowId?: string;
}

export function openRunHistory(history: HistoryFilter): void {
  ask({ sparkId: null, tab: 'runs', history });
}

export function openSparkMemory(sparkId: string): void {
  ask({ sparkId, tab: 'crew', memory: true });
}

export function openBuilderChat(): void {
  ask({ sparkId: null, tab: 'crew', builder: true });
}

export function useSparksPageOpener(open: () => void): void {
  useEffect(() => {
    appOpeners.add(open);
    return () => {
      appOpeners.delete(open);
    };
  }, [open]);
}

export function useSparksPageRequests(select: (request: SparksPageRequest) => void): void {
  useEffect(() => {
    const take = () => {
      const asked = pending;
      pending = null;
      if (asked) select(asked);
    };
    if (!pending && workflowPlace) pending = { sparkId: null, tab: 'workflows' };
    take();
    listeners.add(take);
    return () => {
      listeners.delete(take);
    };
  }, [select]);
}

export interface WorkflowPlace {
  workflowId: string;
  tab: string;
}

let workflowPlace: WorkflowPlace | null = null;

export function rememberWorkflowPlace(place: WorkflowPlace | null): void {
  workflowPlace = place;
}

export function rememberedWorkflowPlace(): WorkflowPlace | null {
  return workflowPlace;
}
