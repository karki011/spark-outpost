import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

interface KeptDrafts {
  byKey: Map<string, unknown>;
  listeners: Set<() => void>;
}

const keptByClient = new WeakMap<QueryClient, KeptDrafts>();

function keptIn(client: QueryClient): KeptDrafts {
  const existing = keptByClient.get(client);
  if (existing) return existing;
  const created: KeptDrafts = { byKey: new Map(), listeners: new Set() };
  keptByClient.set(client, created);
  return created;
}

type Change<Draft> = (now: Draft | null) => Draft | null;

export function useKeptDraft<Draft extends string | object>(
  key: string,
): [Draft | null, (change: Change<Draft>) => void] {
  const kept = keptIn(useQueryClient());
  const read = useCallback(() => (kept.byKey.get(key) as Draft | undefined) ?? null, [kept, key]);
  const subscribe = useCallback(
    (listener: () => void) => {
      kept.listeners.add(listener);
      return () => kept.listeners.delete(listener);
    },
    [kept],
  );
  const keep = useCallback(
    (change: Change<Draft>) => {
      const next = change(read());
      if (next === null) kept.byKey.delete(key);
      else kept.byKey.set(key, next);
      for (const listener of kept.listeners) listener();
    },
    [kept, key, read],
  );
  return [useSyncExternalStore(subscribe, read), keep];
}
