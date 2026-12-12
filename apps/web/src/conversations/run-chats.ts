import type { ConversationSummary } from '@spark-outpost/contracts';

export function inChatLists(chat: Pick<ConversationSummary, 'runChat'>): boolean {
  return chat.runChat !== true;
}
