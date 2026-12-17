import type { QueryClient } from '@tanstack/react-query';
import { draftDefaults, isDraft, queryKeys } from './client.ts';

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
