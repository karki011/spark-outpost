import {
  NO_LIVE_THREADS,
  campThreadStatus,
  leadStatus,
  type ConversationSummary,
  type LiveThreads,
} from '@spark-outpost/contracts';
import { inChatLists } from './run-chats.ts';

type ById = ReadonlyMap<string, ConversationSummary>;

function listedById(chats: readonly ConversationSummary[]): ById {
  return new Map(
    chats
      .filter((chat) => chat.archivedAt === null && inChatLists(chat))
      .map((chat) => [chat.id, chat]),
  );
}

function rowParent(chat: ConversationSummary | undefined, listed: ById): string | null {
  if (!chat?.thread || !chat.parent || chat.pinnedAt !== null || !listed.has(chat.id)) return null;
  const parent = listed.get(chat.parent.id);
  return parent && !parent.parent ? parent.id : null;
}

export function hiddenThreadIds(chats: readonly ConversationSummary[]): ReadonlySet<string> {
  const listed = listedById(chats);
  return new Set(chats.filter((chat) => rowParent(chat, listed) !== null).map((chat) => chat.id));
}

export function liveThreadsByParent(
  chats: readonly ConversationSummary[],
): ReadonlyMap<string, LiveThreads> {
  const listed = listedById(chats);
  const live = new Map<string, LiveThreads>();
  for (const chat of chats) {
    const parentId = rowParent(chat, listed);
    const status = chat.thread?.status;
    if (parentId === null || (status !== 'needs_you' && status !== 'working')) continue;
    const known = live.get(parentId) ?? NO_LIVE_THREADS;
    live.set(parentId, {
      needsYou: known.needsYou + (status === 'needs_you' ? 1 : 0),
      working: known.working + (status === 'working' ? 1 : 0),
    });
  }
  return live;
}

export function asLead(
  chat: ConversationSummary,
  threads: LiveThreads | undefined,
): ConversationSummary {
  if (!threads || threads.needsYou + threads.working === 0) return chat;
  const own = campThreadStatus(chat);
  const status = leadStatus(own, threads);
  if (chat.thread?.status === status) return chat;
  return { ...chat, thread: { position: 0, ...chat.thread, status } };
}

export function currentRowIds(
  chats: readonly ConversationSummary[],
  onScreenIds: readonly string[],
): readonly string[] {
  const listed = listedById(chats);
  return [...new Set(onScreenIds.map((id) => rowParent(listed.get(id), listed) ?? id))];
}

export function threadsNeedYouText(count: number): string {
  return count === 1 ? '1 thread needs you' : `${count} threads need you`;
}

export function threadsWorkingText(count: number): string {
  return count === 1 ? '1 thread working' : `${count} threads working`;
}

export function liveThreadsText(threads: LiveThreads): string | null {
  const parts = [
    ...(threads.needsYou > 0 ? [threadsNeedYouText(threads.needsYou)] : []),
    ...(threads.working > 0 ? [threadsWorkingText(threads.working)] : []),
  ];
  return parts.length > 0 ? parts.join(', ') : null;
}
