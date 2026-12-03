import type { CloudChat, CloudChatList } from '@spark-outpost/contracts';

export async function openingThenChats(
  opening: () => string[],
  chats: () => Promise<CloudChat[]>,
): Promise<CloudChatList> {
  const inFlight = opening();
  return { chats: await chats(), opening: inFlight };
}
