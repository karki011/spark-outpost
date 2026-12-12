import type { QueryClient } from '@tanstack/react-query';
import type { ConversationDetail, ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { patchOlderChats } from './use-older-chats.ts';

const SEARCH_ROOT = ['conversation-search'] as const;

export type SummaryPatch = Partial<ConversationSummary>;

export function patchSummaries(client: QueryClient, id: string, patch: SummaryPatch): void {
  const apply = (list: ConversationSummary[] | undefined) =>
    list?.map((chat) => (chat.id === id ? { ...chat, ...patch } : chat));
  client.setQueryData<ConversationSummary[]>(queryKeys.conversations, apply);
  patchOlderChats(client, apply);
  client.setQueriesData<ConversationSummary[]>({ queryKey: SEARCH_ROOT }, apply);
  client.setQueryData<ConversationDetail>(queryKeys.conversation(id), (detail) =>
    detail ? { ...detail, conversation: { ...detail.conversation, ...patch } } : detail,
  );
}

export async function refreshLists(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true }),
    client.invalidateQueries({ queryKey: SEARCH_ROOT }),
  ]);
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
