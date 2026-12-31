import { useQuery, type QueryClient } from '@tanstack/react-query';
import { draftDefaults, isDraft, queryKeys, useApi } from './client.ts';

export function useChatDetail(conversationId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
  });
}

export function invalidateChatDetail(client: QueryClient, conversationId: string): Promise<void> {
  return client.invalidateQueries({
    queryKey: queryKeys.conversation(conversationId),
    exact: true,
  });
}

export function followDraftDefaults(client: QueryClient): void {
  void draftDefaults.get().catch(() => undefined);
  draftDefaults.onChange(() => {
    void client.invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey.length === 2 &&
        queryKey[0] === 'conversations' &&
        typeof queryKey[1] === 'string' &&
        isDraft(queryKey[1]),
    });
  });
}
