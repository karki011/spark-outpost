import { useSyncExternalStore } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';

export function useKeptDraft<T>(queryKey: QueryKey) {
  const client = useQueryClient();
  const read = () => client.getQueryData<T>(queryKey) ?? null;
  const draft = useSyncExternalStore((changed) => client.getQueryCache().subscribe(changed), read);
  const change = (edit: (current: T | null) => T | null): T | null => {
    client.setQueryDefaults(queryKey, { gcTime: Infinity });
    client.setQueryData<T | null>(queryKey, (current) => edit(current ?? null));
    return read();
  };
  return { draft, read, change };
}
