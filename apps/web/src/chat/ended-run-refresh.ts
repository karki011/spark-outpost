import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/client.ts';
import { invalidateLive } from '../app/live/invalidate-live.ts';

export const ENDED_REFRESH_TRIES = 5;
export const ENDED_REFRESH_BASE_MS = 500;

export function endedRefreshDelay(tries: number): number {
  return tries === 0 ? 0 : ENDED_REFRESH_BASE_MS * 2 ** (tries - 1);
}

const unwatched = () => undefined;

function useChatLoading(conversationId: string, watching: boolean): boolean {
  const client = useQueryClient();
  const subscribe = useCallback(
    (changed: () => void) =>
      watching ? client.getQueryCache().subscribe(notifyManager.batchCalls(changed)) : unwatched,
    [client, watching],
  );
  const loading = () =>
    watching &&
    client.isFetching({ queryKey: queryKeys.conversation(conversationId), exact: true }) > 0;
  return useSyncExternalStore(subscribe, loading, loading);
}

export function useEndedRunRefresh(conversationId: string, ended: boolean): void {
  const client = useQueryClient();
  const loading = useChatLoading(conversationId, ended);
  const [tries, setTries] = useState(0);
  if (!ended && tries !== 0) setTries(0);
  useEffect(() => {
    if (!ended || loading || tries >= ENDED_REFRESH_TRIES) return;
    const timer = setTimeout(() => {
      invalidateLive(client, { queryKey: queryKeys.conversation(conversationId), exact: true });
      setTries(tries + 1);
    }, endedRefreshDelay(tries));
    return () => clearTimeout(timer);
  }, [client, conversationId, ended, loading, tries]);
}
