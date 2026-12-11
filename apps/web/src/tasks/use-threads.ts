import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { threadsResponseSchema, type ThreadsResponse } from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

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
};

export function useThreads(parentId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: threadKeys.of(parentId ?? ''),
    queryFn: () => threadsApi.list(parentId!),
    enabled: enabled && Boolean(parentId),
    select: (response) => response.threads,
  });
}

export function useStartAnyway(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (threadChatId: string) => threadsApi.start(parentId, threadChatId),
    onSuccess: (response) => client.setQueryData(threadKeys.of(parentId), response),
  });
}
