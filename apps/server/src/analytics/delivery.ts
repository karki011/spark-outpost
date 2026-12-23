import type { Delivery, MergedPull } from '@spark-outpost/contracts';
import { quantile, roundTo } from './tally.ts';

export interface PullWork {
  conversationId: string;
  repo: string;
  number: number;
  title: string | null;
  url: string;
  openedAt: Date;
  mergedAt: Date;
  inWindow: boolean;
  startedAt: Date | null;
  costUsd: number | null;
  unpricedRuns: number;
}

function openTogether(pulls: readonly PullWork[]): PullWork[][] {
  const found: PullWork[][] = [];
  let lastMerge = 0;
  for (const pull of pulls.toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime())) {
    const batch = found.at(-1);
    if (batch && pull.openedAt.getTime() <= lastMerge) batch.push(pull);
    else found.push([pull]);
    lastMerge = Math.max(lastMerge, pull.mergedAt.getTime());
  }
  return found;
}

function batches(pulls: readonly PullWork[]): PullWork[][] {
  const chats = new Set(pulls.map((pull) => pull.conversationId));
  return [...chats].flatMap((chat) =>
    openTogether(pulls.filter((pull) => pull.conversationId === chat)),
  );
}

function batchCost(batch: readonly PullWork[]): number | null {
  if (batch.some((pull) => pull.unpricedRuns > 0)) return null;
  const costs = batch.flatMap((pull) => (pull.costUsd === null ? [] : [pull.costUsd]));
  if (costs.length === 0) return null;
  return costs.reduce((sum, cost) => sum + cost, 0) / batch.length;
}

function mergedPulls(batch: readonly PullWork[]): MergedPull[] {
  const cost = batchCost(batch);
  return batch
    .filter((pull) => pull.inWindow)
    .map((pull) => ({
      repo: pull.repo,
      number: pull.number,
      title: pull.title,
      url: pull.url,
      mergedAt: pull.mergedAt.toISOString(),
      workMs: pull.startedAt ? pull.mergedAt.getTime() - pull.startedAt.getTime() : null,
      openMs: Math.max(0, pull.mergedAt.getTime() - pull.openedAt.getTime()),
      costUsd: cost === null ? null : roundTo(cost, 6),
    }));
}

export function delivery(work: readonly PullWork[]): Delivery {
  const pulls = batches(work)
    .flatMap(mergedPulls)
    .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
  const costs = pulls.flatMap((pull) => (pull.costUsd === null ? [] : [pull.costUsd]));
  const costUsd = costs.reduce((sum, cost) => sum + cost, 0);
  return {
    merged: pulls.length,
    priced: costs.length,
    costUsd: roundTo(costUsd, 6),
    costPerPullUsd: costs.length > 0 ? roundTo(costUsd / costs.length, 6) : null,
    medianWorkMs: quantile(
      pulls.flatMap((pull) => (pull.workMs === null ? [] : [pull.workMs])),
      0.5,
    ),
    medianOpenMs: quantile(
      pulls.map((pull) => pull.openMs),
      0.5,
    ),
    pulls,
  };
}
