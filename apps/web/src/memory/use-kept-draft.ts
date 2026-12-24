import { useCallback, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

const keptByClient = new WeakMap<QueryClient, Map<string, unknown>>();

function keptIn(client: QueryClient): Map<string, unknown> {
  const existing = keptByClient.get(client);
  if (existing) return existing;
  const created = new Map<string, unknown>();
  keptByClient.set(client, created);
  return created;
}

export function useKeptDraft<Draft extends string | object>(
  key: string,
): [Draft | null, (draft: Draft | null) => void] {
  const kept = keptIn(useQueryClient());
  const [draft, setDraft] = useState<Draft | null>(
    () => (kept.get(key) as Draft | undefined) ?? null,
  );
  const keep = useCallback(
    (next: Draft | null) => {
      if (next === null) kept.delete(key);
      else kept.set(key, next);
      setDraft(next);
    },
    [kept, key],
  );
  return [draft, keep];
}
