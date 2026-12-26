import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemoryCommandResult } from '@spark-outpost/contracts';
import { aboutMeKey } from '../../api/about-me.ts';
import { campBriefingKey, campListKey } from '../../api/camp-memory.ts';
import { aboutMeSuggestedKey, memorySuggestedApi } from '../../api/memory-suggested.ts';

export function useAboutMeSuggested() {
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
}

export function useDecideSuggested(campId: string | null, decided: Decided) {
  const queryClient = useQueryClient();
  const attempt = useRef<{ id: string; operationId: string } | null>(null);
  const refresh = () =>
    Promise.all(
      (campId
        ? [campBriefingKey(campId), campListKey]
        : [aboutMeKey, aboutMeSuggestedKey, campListKey]
      ).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  const keep = useMutation({
    mutationFn: (id: string): Promise<MemoryCommandResult> => {
      if (attempt.current?.id !== id) attempt.current = { id, operationId: crypto.randomUUID() };
      return memorySuggestedApi.keep(id, attempt.current.operationId);
    },
    onSuccess: async (result) => {
      attempt.current = null;
      await refresh();
      decided.onKept(result);
    },
    onError: async (error) => {
      await refresh();
      decided.onFailed(error);
    },
  });
  const dismiss = useMutation({
    mutationFn: memorySuggestedApi.dismiss,
    onSuccess: async () => {
      await refresh();
      decided.onDismissed();
    },
    onError: async (error) => {
      await refresh();
      decided.onFailed(error);
    },
  });
  return { keep, dismiss };
}
