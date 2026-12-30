import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CHAT_LIST_PAGE, type ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../../api/client.ts';
import { useThreads, useThreadsOf } from '../../tasks/use-threads.ts';
import { replyThreads, type ReplyThread, type StartedThread } from './reply-threads.ts';

const NO_CHATS: readonly ConversationSummary[] = [];

export interface ReplyThreads {
  threads: ReplyThread[];
  goneIds: readonly string[];
}

export function useReplyThreads(parentId: string, started: readonly StartedThread[]): ReplyThreads {
  const api = useApi();
  const own = useThreads(parentId);
  const list = useQuery({ queryKey: queryKeys.conversations, queryFn: api.listConversations });
  const chats = list.data ?? NO_CHATS;
  const ownIds = new Set(own.data?.map((row) => row.id));
  const missing = own.data ? started.filter((thread) => !ownIds.has(thread.id)) : [];
  const missingChats = missing.flatMap(({ id }) => chats.find((chat) => chat.id === id) ?? []);
  const newParents = new Set(
    missingChats.flatMap(({ parent }) => (parent && parent.id !== parentId ? [parent.id] : [])),
  );
  const moved = useThreadsOf([...newParents]);

  const [gone, setGone] = useState<readonly string[]>([]);
  const upToDate = own.data && list.data && !own.isFetching && !list.isFetching;
  if (upToDate && chats.length < CHAT_LIST_PAGE) {
    const listedIds = new Set(missingChats.map((chat) => chat.id));
    const next = missing.map((thread) => thread.id).filter((id) => !listedIds.has(id));
    if (next.join() !== gone.join()) setGone(next);
  }

  const threads = replyThreads(started, own.data && [...own.data, ...moved]);
  const found = new Set(threads.flatMap((thread) => (thread.row ? [thread.id] : [])));
  return { threads, goneIds: gone.filter((id) => !found.has(id)) };
}
