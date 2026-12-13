import { campChatTitle, type ConversationSummary } from '@spark-outpost/contracts';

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

export function parentMarkText(chat: ConversationSummary, campShown = false): string | null {
  if (chat.parent) return `↳ ${campShown ? campChatTitle(chat.parent.title) : chat.parent.title}`;
  if (chat.formerParent) return `· was part of ${chat.formerParent.title}`;
  return null;
}

export function nameInParent(chat: ConversationSummary): string {
  return chat.parent ? `${chat.title} in ${chat.parent.title}` : chat.title;
}

export function markedTitle(chat: ConversationSummary, campShown = false): string {
  const mark = parentMarkText(chat, campShown);
  const title = campShown ? campChatTitle(chat.title) : chat.title;
  return mark ? `${title} ${mark}` : title;
}
