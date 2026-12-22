import { useEffect } from 'react';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { inChatLists } from '../conversations/run-chats.ts';
import { hiddenThreadIds } from '../conversations/thread-parents.ts';
import type { ChatSplitControl } from '../chat/split/use-chat-split.ts';

export function firstListedChat(chats: readonly ConversationSummary[]): string | null {
  const hidden = hiddenThreadIds(chats);
  const first = chats.find((chat) => !chat.archivedAt && inChatLists(chat) && !hidden.has(chat.id));
  return first?.id ?? null;
}

export function useActiveChat(
  split: ChatSplitControl,
  chats: readonly ConversationSummary[] | undefined,
  draftId: string,
): string | null {
  const fallback = chats ? firstListedChat(chats) : null;
  const latch = split.restored && split.primary === null ? fallback : null;
  useEffect(() => {
    if (latch !== null) split.showIfEmpty(latch);
  }, [latch, split]);
  return split.primary ?? fallback ?? (chats ? draftId : null);
}
