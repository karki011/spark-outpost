import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { Tag, UpdateWorkItemRequest } from '@spark-outpost/contracts';
import { sparkRunApi, sparkRunKeys } from './spark-run-api.ts';

export function useSparkRuns(query: string) {
  return useInfiniteQuery({
    queryKey: sparkRunKeys.runs(query),
    queryFn: ({ pageParam }) => sparkRunApi.runs(query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useSparkRunSummary(query: string) {
  return useQuery({
    queryKey: sparkRunKeys.summary(query),
    queryFn: () => sparkRunApi.summary(query),
    placeholderData: keepPreviousData,
  });
}

export function useSparkRunBoard(enabled: boolean) {
  return useQuery({
    queryKey: sparkRunKeys.board,
    queryFn: sparkRunApi.board,
    enabled,
    staleTime: 0,
  });
}

export function useWorkItemDetail(id: string | null) {
  return useQuery({
    queryKey: sparkRunKeys.workItem(id ?? ''),
    queryFn: () => sparkRunApi.workItem(id ?? ''),
    enabled: id !== null,
  });
}

export function useChatTags(conversationId: string) {
  return useQuery({
    queryKey: sparkRunKeys.tags(conversationId),
    queryFn: () => sparkRunApi.tags(conversationId),
  });
}

export function useSparkRunMutations(conversationId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: sparkRunKeys.all });
  return {
    track: useMutation({
      mutationFn: (title?: string) => sparkRunApi.track({ conversationId, title }),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: (args: { id: string; body: UpdateWorkItemRequest }) =>
        sparkRunApi.update(args.id, args.body),
      onSuccess: refresh,
    }),
    stopTracking: useMutation({
      mutationFn: (id: string) => sparkRunApi.stopTracking(id),
      onSuccess: refresh,
    }),
    tags: useMutation({
      mutationFn: (tags: Tag[]) => sparkRunApi.putTags(conversationId, { tags }),
      onSuccess: (saved) => {
        client.setQueryData(sparkRunKeys.tags(conversationId), saved);
        return refresh();
      },
    }),
  };
}
