import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  startSuggestionResponseSchema,
  threadsResponseSchema,
  type StartSuggestionResponse,
  type ThreadsResponse,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { queryKeys, request } from '../api/client.ts';

export const threadKeys = {
  all: ['threads'] as const,
  of: (conversationId: string) => ['threads', conversationId] as const,
};

const threadsApi = {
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

export function useThreads(parentId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: threadKeys.of(parentId ?? ''),
    queryFn: () => threadsApi.list(parentId!),
    enabled: enabled && Boolean(parentId),
    select: (response) => response.threads,
  });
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
  return useMutation({
    mutationFn: (threadChatId: string) => threadsApi.start(parentId, threadChatId),
    onSuccess: (response) => client.setQueryData(threadKeys.of(parentId), response),
  });
}

export function useSkipCheck(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (threadChatId: string) => threadsApi.skipCheck(parentId, threadChatId),
    onSuccess: (response) => client.setQueryData(threadKeys.of(parentId), response),
  });
}

export function useStartSuggestion(campChatId: string) {
  const client = useQueryClient();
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
