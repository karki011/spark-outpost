import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  settleThreadResponseSchema,
  startSuggestionResponseSchema,
  threadsResponseSchema,
  type SettleThreadResponse,
  type StartSuggestionResponse,
  type ThreadsResponse,
  type ThreadRow,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import type { PlaceConnection } from '../places/place.ts';

export const threadKeys = {
  all: ['threads'] as const,
  of: (conversationId: string) => ['threads', conversationId] as const,
};

function createThreadsApi({ request }: PlaceConnection) {
  return {
    list: (conversationId: string): Promise<ThreadsResponse> =>
      request(threadsResponseSchema, `/conversations/${conversationId}/threads`),
    start: (conversationId: string, threadChatId: string): Promise<ThreadsResponse> =>
      request(
        threadsResponseSchema,
        `/conversations/${conversationId}/threads/${threadChatId}/start`,
        { method: 'POST', body: '{}' },
      ),
    skipCheck: (conversationId: string, threadChatId: string): Promise<ThreadsResponse> =>
      request(
        threadsResponseSchema,
        `/conversations/${conversationId}/threads/${threadChatId}/skip-check`,
        { method: 'POST', body: '{}' },
      ),
    settle: (threadId: string): Promise<SettleThreadResponse> =>
      request(settleThreadResponseSchema, `/threads/${threadId}/settle`, {
        method: 'POST',
        body: '{}',
      }),
    reopen: (threadId: string): Promise<SettleThreadResponse> =>
      request(settleThreadResponseSchema, `/threads/${threadId}/reopen`, {
        method: 'POST',
        body: '{}',
      }),
    startSuggestion: (
      conversationId: string,
      suggestionId: string,
    ): Promise<StartSuggestionResponse> =>
      request(
        startSuggestionResponseSchema,
        `/conversations/${conversationId}/thread-suggestions/${suggestionId}/start`,
        { method: 'POST', body: '{}' },
      ),
  };
}

type ThreadsApi = ReturnType<typeof createThreadsApi>;

function threadsQuery(threadsApi: ThreadsApi, parentId: string) {
  return {
    queryKey: threadKeys.of(parentId),
    queryFn: () => threadsApi.list(parentId),
    select: (response: ThreadsResponse) => response.threads,
  };
}

export function useThreads(parentId: string | null | undefined, enabled = true) {
  const threadsApi = usePlaceApi(createThreadsApi);
  return useQuery({
    ...threadsQuery(threadsApi, parentId ?? ''),
    enabled: enabled && Boolean(parentId),
  });
}

export function useThreadsOf(parentIds: readonly string[]): ThreadRow[] {
  const threadsApi = usePlaceApi(createThreadsApi);
  const lists = useQueries({
    queries: parentIds.map((parentId) => threadsQuery(threadsApi, parentId)),
  });
  return lists.flatMap((list) => list.data ?? []);
}

export function useThreadStatus(
  parentId: string | null | undefined,
  threadId: string | null,
): ThreadStatus | null | 'loading' {
  const rows = useThreads(parentId, threadId !== null);
  if (threadId !== null && rows.isPending) return 'loading';
  if (!rows.data) return null;
  return rows.data.find((row) => row.id === threadId)?.status ?? null;
}

export function useStartAnyway(parentId: string) {
  const client = useQueryClient();
  const threadsApi = usePlaceApi(createThreadsApi);
  return useMutation({
    mutationFn: (threadChatId: string) => threadsApi.start(parentId, threadChatId),
    onSuccess: (response) => client.setQueryData(threadKeys.of(parentId), response),
  });
}

export function useSkipCheck(parentId: string) {
  const client = useQueryClient();
  const threadsApi = usePlaceApi(createThreadsApi);
  return useMutation({
    mutationFn: (threadChatId: string) => threadsApi.skipCheck(parentId, threadChatId),
    onSuccess: (response) => client.setQueryData(threadKeys.of(parentId), response),
  });
}

function showSettled(client: QueryClient, { parentId, thread }: SettleThreadResponse) {
  if (parentId !== null) {
    client.setQueryData<ThreadsResponse>(
      threadKeys.of(parentId),
      (known) =>
        known && {
          ...known,
          threads: known.threads.map((row) => (row.id === thread.id ? thread : row)),
        },
    );
  }
  void client.invalidateQueries({ queryKey: threadKeys.all });
  void client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true });
  void client.invalidateQueries({ queryKey: queryKeys.conversation(thread.id), exact: true });
}

export function useSettleThread() {
  const client = useQueryClient();
  const threadsApi = usePlaceApi(createThreadsApi);
  return useMutation({
    mutationFn: (threadId: string) => threadsApi.settle(threadId),
    onSuccess: (response) => showSettled(client, response),
  });
}

export function useReopenThread() {
  const client = useQueryClient();
  const threadsApi = usePlaceApi(createThreadsApi);
  return useMutation({
    mutationFn: (threadId: string) => threadsApi.reopen(threadId),
    onSuccess: (response) => showSettled(client, response),
  });
}

export function useStartSuggestion(campChatId: string) {
  const client = useQueryClient();
  const threadsApi = usePlaceApi(createThreadsApi);
  return useMutation({
    mutationFn: (suggestionId: string) => threadsApi.startSuggestion(campChatId, suggestionId),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.conversation(campChatId), exact: true }),
        client.invalidateQueries({ queryKey: threadKeys.of(campChatId) }),
      ]);
    },
  });
}
