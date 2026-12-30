import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { Tag, UpdateWorkItemRequest } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createSparkRunApi, sparkRunKeys } from './spark-run-api.ts';

export function useSparkRuns(query: string) {
  const sparkRunApi = usePlaceApi(createSparkRunApi);
  return useInfiniteQuery({
    queryKey: sparkRunKeys.runs(query),
    queryFn: ({ pageParam }) => sparkRunApi.runs(query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useSparkRunSummary(query: string) {
  const sparkRunApi = usePlaceApi(createSparkRunApi);
  return useQuery({
    queryKey: sparkRunKeys.summary(query),
    queryFn: () => sparkRunApi.summary(query),
    placeholderData: keepPreviousData,
  });
}

export function useWorkItemDetail(id: string | null) {
  const sparkRunApi = usePlaceApi(createSparkRunApi);
  return useQuery({
    queryKey: sparkRunKeys.workItem(id ?? ''),
    queryFn: () => sparkRunApi.workItem(id ?? ''),
    enabled: id !== null,
  });
}

export function useChatTags(conversationId: string) {
  const sparkRunApi = usePlaceApi(createSparkRunApi);
  return useQuery({
    queryKey: sparkRunKeys.tags(conversationId),
    queryFn: () => sparkRunApi.tags(conversationId),
  });
}

export function useSparkRunMutations(conversationId: string) {
  const client = useQueryClient();
  const sparkRunApi = usePlaceApi(createSparkRunApi);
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
