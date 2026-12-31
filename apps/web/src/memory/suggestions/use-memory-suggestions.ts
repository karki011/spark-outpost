import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemorySuggestion, MemorySuggestionsState } from '@spark-outpost/contracts';
import { aboutMeKey } from '../../api/about-me.ts';
import { ApiError } from '../../api/client.ts';
import { memoryLearningKey } from '../../api/memory-learning.ts';
import { createMemorySuggestionsApi, memorySuggestionsKey } from '../../api/memory-suggestions.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { sparkMemoryKey } from '../memory-api.ts';

const REVIEW_CHECK_MS = 3_000;
const SPARK_MEMORIES = ['teammates', 'memory'] as const;

export function useMemorySuggestions() {
  const memorySuggestionsApi = usePlaceApi(createMemorySuggestionsApi);
  return useQuery({
    queryKey: memorySuggestionsKey,
    queryFn: memorySuggestionsApi.state,
    refetchInterval: (query) => (query.state.data?.reviewing ? REVIEW_CHECK_MS : false),
  });
}

export function useSuggestionsChange<Input = void>(
  change: (input: Input) => Promise<MemorySuggestionsState>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (state) => {
      queryClient.setQueryData(memorySuggestionsKey, state);
      void queryClient.invalidateQueries({ queryKey: SPARK_MEMORIES });
      void queryClient.invalidateQueries({ queryKey: memoryLearningKey });
    },
  });
}

interface Accept {
  suggestion: MemorySuggestion;
  operationId: string;
  text: string | null;
}

function acceptBody({ suggestion, operationId, text }: Accept) {
  const lineId = suggestion.replaces?.lineId;
  return {
    operationId,
    ...(text === null ? {} : { text }),
    ...(lineId ? { lineId } : {}),
  };
}

export function useAcceptSuggestion() {
  const memorySuggestionsApi = usePlaceApi(createMemorySuggestionsApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accept: Accept) =>
      memorySuggestionsApi.accept(accept.suggestion.id, acceptBody(accept)),
    onSuccess: ({ state }, { suggestion }) => {
      queryClient.setQueryData(memorySuggestionsKey, state);
      const { target } = suggestion;
      void queryClient.invalidateQueries({
        queryKey: target.kind === 'spark' ? sparkMemoryKey(target.sparkId) : aboutMeKey,
      });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: memorySuggestionsKey });
      }
    },
  });
}
