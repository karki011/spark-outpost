import type { ConversationSummary } from '@spark-outpost/contracts';

export interface ThreadTree {
  roots: ConversationSummary[];
  subs: ReadonlyMap<string, readonly ConversationSummary[]>;
}

export const doneShownKey = (parentId: string): string => `threads-done-shown:${parentId}`;
export const threadRowsId = (parentId: string): string => `threads:${parentId}`;

export function flatTree(chats: readonly ConversationSummary[]): ThreadTree {
  return { roots: [...chats], subs: new Map() };
}

function listedParents(chats: readonly ConversationSummary[]): Set<string> {
  return new Set(chats.filter((chat) => !chat.archivedAt && !chat.thread).map((chat) => chat.id));
}

function nestsUnder(chat: ConversationSummary, parents: ReadonlySet<string>): string | null {
  if (chat.archivedAt || !chat.thread || !chat.parent) return null;
  return parents.has(chat.parent.id) ? chat.parent.id : null;
}

export function leavingDeletedParents(
  chats: readonly ConversationSummary[],
  deleting: ReadonlySet<string>,
): ConversationSummary[] {
  return chats.flatMap((chat) => {
    if (deleting.has(chat.id)) return [];
    if (!chat.parent || !deleting.has(chat.parent.id)) return [chat];
    const { parent, ...rest } = chat;
    return [{ ...rest, formerParent: { title: parent.title } }];
  });
}

export function threadTree(chats: readonly ConversationSummary[]): ThreadTree {
  const parents = listedParents(chats);
  const subs = new Map<string, ConversationSummary[]>();
  const roots: ConversationSummary[] = [];
  for (const chat of chats) {
    const parentId = nestsUnder(chat, parents);
    if (parentId === null) roots.push(chat);
    else subs.set(parentId, [...(subs.get(parentId) ?? []), chat]);
  }
  for (const [parentId, listed] of subs) {
    subs.set(
      parentId,
      listed.toSorted((a, b) => (a.thread?.position ?? 0) - (b.thread?.position ?? 0)),
    );
  }
  return { roots, subs };
}

export function threadCountLabel(count: number): string {
  return count === 1 ? '1 thread' : `${count} threads`;
}

export function treePlacement(tree: ThreadTree): string {
  return [...tree.subs]
    .flatMap(([parentId, listed]) => listed.map((chat) => `${chat.id}:${parentId}`))
    .join();
}

export function parentMarkText(chat: ConversationSummary): string | null {
  if (chat.parent) return `↳ ${chat.parent.title}`;
  if (chat.formerParent) return `· was part of ${chat.formerParent.title}`;
  return null;
}

export function nameInParent(chat: ConversationSummary): string {
  return chat.parent ? `${chat.title} in ${chat.parent.title}` : chat.title;
}

export function markedTitle(chat: ConversationSummary): string {
  const mark = parentMarkText(chat);
  return mark ? `${chat.title} ${mark}` : chat.title;
}
