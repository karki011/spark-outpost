import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { MemoryLearnedEntry, MemoryLearningState } from '@spark-outpost/contracts';
import { aboutMeKey } from '../api/about-me.ts';
import { createMemoryLearningApi, memoryLearningKey } from '../api/memory-learning.ts';
import { memorySuggestionsKey } from '../api/memory-suggestions.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createMemoryApi } from './memory-api.ts';

const SPARK_MEMORIES = ['teammates', 'memory'] as const;

export function useMemoryLearning() {
  const memoryLearningApi = usePlaceApi(createMemoryLearningApi);
  return useQuery({ queryKey: memoryLearningKey, queryFn: memoryLearningApi.state });
}

function refresh(queryClient: QueryClient, state?: MemoryLearningState): void {
  if (state) queryClient.setQueryData(memoryLearningKey, state);
  else void queryClient.invalidateQueries({ queryKey: memoryLearningKey });
  for (const queryKey of [SPARK_MEMORIES, aboutMeKey, memorySuggestionsKey]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export function useLearningChange<Input = void>(
  change: (input: Input) => Promise<MemoryLearningState>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (state) => refresh(queryClient, state),
  });
}

interface Keep {
  entry: MemoryLearnedEntry;
  operationId: string;
  text: string | null;
}

export function useKeepLearned() {
  const memoryLearningApi = usePlaceApi(createMemoryLearningApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entry, operationId, text }: Keep) =>
      memoryLearningApi.keep(entry.id, text === null ? { operationId } : { operationId, text }),
    onSuccess: ({ state }) => refresh(queryClient, state),
  });
}

export function useUndoLearned() {
  const memoryApi = usePlaceApi(createMemoryApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (operationId: string) => memoryApi.undo(operationId),
    onSuccess: () => refresh(queryClient),
  });
}
