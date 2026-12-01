import type {
  BoardCard,
  BoardChat,
  SparkRun,
  SparkRunStatus,
  SparkRunTag,
} from '@spark-outpost/contracts';

export interface Target {
  conversationId: string;
  workItemId: string | null;
  title: string;
  chatTitle: string;
  status: SparkRunStatus;
  archived: boolean;
  tags: SparkRunTag[];
  run: SparkRun | null;
}

export function targetOfRun(run: SparkRun): Target {
  return {
    conversationId: run.conversationId,
    workItemId: run.workItemId,
    title: run.chatTitle,
    chatTitle: run.chatTitle,
    status: run.status,
    archived: run.chatArchived,
    tags: run.tags,
    run,
  };
}

export function targetOfChat(chat: BoardChat): Target {
  return {
    conversationId: chat.conversationId,
    workItemId: null,
    title: chat.chatTitle,
    chatTitle: chat.chatTitle,
    status: chat.status,
    archived: chat.chatArchived,
    tags: chat.tags,
    run: chat.latestRun,
  };
}

export function targetOfCard(card: BoardCard): Target {
  return {
    ...targetOfChat(card.chat),
    workItemId: card.workItem.id,
    title: card.workItem.title,
  };
}
