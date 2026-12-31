import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BuilderChat } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { builderKeys, createBuilderApi } from './builder-api.ts';

const CLOSED_KEY = 'spark.builderDock.closed';

function closedChat(): string | null {
  try {
    return localStorage.getItem(CLOSED_KEY);
  } catch {
    return null;
  }
}

function rememberClosed(conversationId: string): void {
  try {
    localStorage.setItem(CLOSED_KEY, conversationId);
  } catch {
    return;
  }
}

export function forgetClosedBuilder(): void {
  try {
    localStorage.removeItem(CLOSED_KEY);
  } catch {
    return;
  }
}

export function useOngoingBuilder(onOngoing: () => void): () => void {
  const client = useQueryClient();
  const builderApi = usePlaceApi(createBuilderApi);
  const key = builderKeys.current(null, null);
  const current = useQuery({
    queryKey: key,
    queryFn: () => builderApi.current(null, null),
  });
  const chat = current.data ?? null;
  const ongoing = chat !== null && !chat.doneAt && chat.conversationId !== closedChat();
  const offered = useRef(false);
  useEffect(() => {
    if (!ongoing || offered.current) return;
    offered.current = true;
    onOngoing();
  }, [ongoing, onOngoing]);
  return useCallback(() => {
    offered.current = true;
    const shown = client.getQueryData<BuilderChat | null>(builderKeys.current(null, null));
    if (shown) rememberClosed(shown.conversationId);
  }, [client]);
}
