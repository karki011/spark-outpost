import { useEffect, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AttentionItem, AttentionList, ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { invalidateLiveSoon } from '../app/live/invalidate-live.ts';
import { attentionKey, createAttentionApi } from '../attention/attention-api.ts';
import { markedItem, useAttentionItems } from '../attention/use-attention.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { usePageHidden } from '../ui/use-page-hidden.ts';
import { unseenSince } from './chat-blob.ts';
import { patchSummaries } from './chat-summary-cache.ts';

export function unreadSince(
  chat: ConversationSummary | undefined,
  items: readonly AttentionItem[],
): string | null {
  if (!chat) return null;
  const unread = items
    .filter((item) => item.conversationId === chat.id && !item.readAt)
    .map((item) => item.at);
  const since = unseenSince(chat);
  const all = since ? [...unread, since] : unread;
  return all.length > 0 ? all.toSorted().at(-1)! : null;
}

export function showSeen(client: QueryClient, conversationId: string, since: string): void {
  const now = new Date().toISOString();
  const seenAt = Date.parse(since) > Date.parse(now) ? since : now;
  patchSummaries(client, conversationId, { unread: false, seenAt });
  client.setQueryData<AttentionList>(attentionKey, (list) =>
    list
      ? {
          items: list.items.map((item) =>
            item.conversationId === conversationId ? markedItem(item, 'read', seenAt) : item,
          ),
        }
      : list,
  );
}

function confirmSeen(client: QueryClient): void {
  invalidateLiveSoon(client, { queryKey: queryKeys.conversations, exact: true });
  invalidateLiveSoon(client, { queryKey: attentionKey, exact: true });
  invalidateLiveSoon(client, { queryKey: teammateKeys.all });
}

export function useMarkSeen(onScreenId: string | null, chats: readonly ConversationSummary[]) {
  const client = useQueryClient();
  const attentionApi = usePlaceApi(createAttentionApi);
  const hidden = usePageHidden();
  const { items } = useAttentionItems();
  const marked = useRef<string | null>(null);
  const chat = onScreenId ? chats.find((each) => each.id === onScreenId) : undefined;
  const since = unreadSince(chat, items);
  const key = chat && since && !hidden ? `${chat.id}:${since}` : null;
  useEffect(() => {
    if (!key || !since || !onScreenId || marked.current === key) return;
    marked.current = key;
    void attentionApi
      .readChat(onScreenId)
      .then(() => {
        showSeen(client, onScreenId, since);
        confirmSeen(client);
      })
      .catch(() => {
        marked.current = null;
      });
  }, [key, since, onScreenId, client, attentionApi]);
}
