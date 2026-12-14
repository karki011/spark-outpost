import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemorySuggestion, MemorySuggestionsState } from '@spark-outpost/contracts';
import { aboutMeKey } from '../../../api/about-me.ts';
import { memoryLearningKey } from '../../../api/memory-learning.ts';
import { memorySuggestionsApi, memorySuggestionsKey } from '../../../api/memory-suggestions.ts';
import { sparkMemoryKey } from '../../../memory/memory-api.ts';

const REVIEW_CHECK_MS = 3_000;
const SPARK_MEMORIES = ['teammates', 'memory'] as const;

export function useMemorySuggestions() {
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

export function useAcceptSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ suggestion, operationId, text }: Accept) =>
      memorySuggestionsApi.accept(
        suggestion.id,
        text === null ? { operationId } : { operationId, text },
      ),
    onSuccess: ({ state }, { suggestion }) => {
      queryClient.setQueryData(memorySuggestionsKey, state);
      const { target } = suggestion;
      void queryClient.invalidateQueries({
        queryKey: target.kind === 'spark' ? sparkMemoryKey(target.sparkId) : aboutMeKey,
      });
    },
  });
}
