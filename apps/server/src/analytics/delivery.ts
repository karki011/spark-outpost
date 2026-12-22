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
  runs: number;
  startedAt: Date | null;
  costUsd: number | null;
}

function sharesWork(previous: PullWork | undefined, pull: PullWork): boolean {
  if (previous?.conversationId !== pull.conversationId) return false;
  return pull.runs === 0 || pull.openedAt <= previous.mergedAt;
}

function batches(pulls: readonly PullWork[]): PullWork[][] {
  const found: PullWork[][] = [];
  for (const pull of pulls) {
    const batch = found.at(-1);
    if (batch && sharesWork(batch.at(-1), pull)) batch.push(pull);
    else found.push([pull]);
  }
  return found;
}

function batchCost(batch: readonly PullWork[]): number | null {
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
