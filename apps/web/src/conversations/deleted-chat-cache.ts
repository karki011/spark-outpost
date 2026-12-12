import type { QueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { leavingDeletedParents } from './thread-tree.ts';
import { patchOlderChats } from './use-older-chats.ts';

export function dropDeletedChat(client: QueryClient, id: string): void {
  const deleted = new Set([id]);
  const apply = (list: ConversationSummary[] | undefined) =>
    list && leavingDeletedParents(list, deleted);
  client.setQueryData<ConversationSummary[]>(queryKeys.conversations, apply);
  patchOlderChats(client, apply);
  client.setQueriesData<ConversationSummary[]>({ queryKey: queryKeys.conversationSearches }, apply);
  client.removeQueries({ queryKey: queryKeys.conversation(id), exact: true });
}

export async function dropDeletedChatOnceFetched(client: QueryClient, id: string): Promise<void> {
  await Promise.all([
    client.cancelQueries({ queryKey: queryKeys.conversations, exact: true }),
    client.cancelQueries({ queryKey: queryKeys.conversationSearches }),
  ]);
  dropDeletedChat(client, id);
}
