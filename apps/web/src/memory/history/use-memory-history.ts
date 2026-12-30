import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemoryHistoryState, MemoryPreviewChoice } from '@spark-outpost/contracts';
import { memoryLearningKey } from '../../api/memory-learning.ts';
import { memorySuggestionsKey } from '../../api/memory-suggestions.ts';
import {
  createMemoryHistoryApi,
  memoryHistoryKey,
  memoryInventoryKey,
} from '../../api/memory-history.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

const READING_CHECK_MS = 3_000;

export function useMemoryHistory() {
  const memoryHistoryApi = usePlaceApi(createMemoryHistoryApi);
  return useQuery({
    queryKey: memoryHistoryKey,
    queryFn: memoryHistoryApi.state,
    refetchInterval: (query) =>
      query.state.data?.preview?.status === 'running' ? READING_CHECK_MS : false,
  });
}

export function useMemoryInventory(choice: MemoryPreviewChoice, enabled: boolean) {
  const memoryHistoryApi = usePlaceApi(createMemoryHistoryApi);
  return useQuery({
    queryKey: memoryInventoryKey(choice),
    queryFn: () => memoryHistoryApi.inventory(choice),
    enabled,
  });
}

export function useHistoryChange<Input = void>(
  change: (input: Input) => Promise<MemoryHistoryState>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (state) => {
      queryClient.setQueryData(memoryHistoryKey, state);
      void queryClient.invalidateQueries({ queryKey: memorySuggestionsKey });
      void queryClient.invalidateQueries({ queryKey: memoryLearningKey });
    },
  });
}
