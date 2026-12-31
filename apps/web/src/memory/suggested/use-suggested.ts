import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemoryCommandResult } from '@spark-outpost/contracts';
import { aboutMeKey } from '../../api/about-me.ts';
import { campBriefingKey, campListKey } from '../../api/camp-memory.ts';
import { ApiError } from '../../api/client.ts';
import { aboutMeSuggestedKey, createMemorySuggestedApi } from '../../api/memory-suggested.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

export function useAboutMeSuggested() {
  const memorySuggestedApi = usePlaceApi(createMemorySuggestedApi);
  return useQuery({
    queryKey: aboutMeSuggestedKey,
    queryFn: memorySuggestedApi.aboutMe,
    staleTime: 0,
  });
}

interface Decided {
  onKept: (result: MemoryCommandResult) => void;
  onDismissed: () => void;
  onFailed: (error: Error) => void;
  onGone: (words: string) => void;
}

function refusedByServer(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

export function useDecideSuggested(campId: string | null, decided: Decided) {
  const queryClient = useQueryClient();
  const memorySuggestedApi = usePlaceApi(createMemorySuggestedApi);
  const attempt = useRef<{ id: string; operationId: string } | null>(null);
  const refresh = () =>
    Promise.all(
      (campId ? [campBriefingKey(campId), campListKey] : [aboutMeKey, campListKey]).map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  const failed = async (error: Error) => {
    const gone = error instanceof ApiError && error.status === 404;
    if (gone) decided.onGone(error.message);
    await refresh();
    if (!gone) decided.onFailed(error);
  };
  const keepFailed = (error: Error) => {
    if (refusedByServer(error)) return failed(error);
    decided.onFailed(error);
  };
  const keep = useMutation({
    mutationFn: (id: string): Promise<MemoryCommandResult> => {
      if (attempt.current?.id !== id) attempt.current = { id, operationId: crypto.randomUUID() };
      const { operationId } = attempt.current;
      return memorySuggestedApi.keep(id, campId, operationId).catch((error: unknown) => {
        if (refusedByServer(error)) throw error;
        return memorySuggestedApi.keep(id, campId, operationId);
      });
    },
    onSuccess: async (result) => {
      attempt.current = null;
      await refresh();
      decided.onKept(result);
    },
    onError: keepFailed,
  });
  const dismiss = useMutation({
    mutationFn: (id: string) => memorySuggestedApi.dismiss(id, campId),
    onSuccess: async () => {
      await refresh();
      decided.onDismissed();
    },
    onError: failed,
  });
  return { keep, dismiss };
}
