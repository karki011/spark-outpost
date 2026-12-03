import type { SparkRun, SparkRunStatus, SparkRunTag } from '@spark-outpost/contracts';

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

export function freshTarget(target: Target, runs: readonly SparkRun[]): Target {
  const run =
    runs.find((candidate) => candidate.id === target.run?.id) ??
    (target.run ? undefined : runs.find((c) => c.conversationId === target.conversationId));
  if (!run) return target;
  return { ...targetOfRun(run), workItemId: target.workItemId, title: target.title };
}

export function targetDropped(target: Target, runs: readonly SparkRun[] | undefined): boolean {
  if (target.workItemId || !runs) return false;
  return !runs.some((run) =>
    target.run ? run.id === target.run.id : run.conversationId === target.conversationId,
  );
}
