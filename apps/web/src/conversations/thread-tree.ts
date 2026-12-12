import type { ConversationSummary } from '@spark-outpost/contracts';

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

export function threadCountLabel(count: number): string {
  return count === 1 ? '1 thread' : `${count} threads`;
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
