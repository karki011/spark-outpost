import type { ConversationSummary } from '@spark-outpost/contracts';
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

export function threadsNeedingYou(
  chats: readonly ConversationSummary[],
): ReadonlyMap<string, number> {
  const listed = listedById(chats);
  const counts = new Map<string, number>();
  for (const chat of chats) {
    const parentId = rowParent(chat, listed);
    if (parentId === null || chat.thread?.status !== 'needs_you') continue;
    counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  }
  return counts;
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
