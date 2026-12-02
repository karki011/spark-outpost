import type {
  BoardCard,
  BoardChat,
  SparkRun,
  SparkRunBoardResponse,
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

function boardTarget(target: Target, board: SparkRunBoardResponse): Target | null {
  for (const column of board.columns) {
    const card = column.cards.find(
      (candidate) => candidate.chat.conversationId === target.conversationId,
    );
    if (card) return targetOfCard(card);
  }
  const chat = board.noWorkItem.find(
    (candidate) => candidate.conversationId === target.conversationId,
  );
  return chat ? targetOfChat(chat) : null;
}

export function freshTarget(
  target: Target,
  runs: readonly SparkRun[],
  board: SparkRunBoardResponse | undefined,
): Target {
  const run =
    runs.find((candidate) => candidate.id === target.run?.id) ??
    (target.run ? undefined : runs.find((c) => c.conversationId === target.conversationId));
  const fresh = run ? targetOfRun(run) : board ? boardTarget(target, board) : null;
  if (!fresh) return target;
  return { ...fresh, workItemId: target.workItemId, title: target.title };
}

export function targetDropped(
  target: Target,
  runs: readonly SparkRun[] | undefined,
  board: SparkRunBoardResponse | undefined,
): boolean {
  if (target.workItemId) return false;
  if (runs) {
    return !runs.some((run) =>
      target.run ? run.id === target.run.id : run.conversationId === target.conversationId,
    );
  }
  return board ? boardTarget(target, board) === null : false;
}
