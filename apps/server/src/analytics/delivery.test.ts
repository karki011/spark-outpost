import { describe, expect, it } from 'vitest';
import { delivery, type PullWork } from './delivery.ts';

const at = (hour: number) => new Date(Date.UTC(2026, 11, 1, hour));

const pull = (number: number, overrides: Partial<PullWork> = {}): PullWork => ({
  conversationId: 'chat',
  repo: 'pantry/api',
  number,
  title: null,
  url: `https://github.com/pantry/api/pull/${number}`,
  openedAt: at(2),
  mergedAt: at(4),
  inWindow: true,
  startedAt: at(0),
  costUsd: 3,
  unpricedRuns: 0,
  ...overrides,
});

describe('delivery', () => {
  it('has no averages without merged pull requests', () => {
    expect(delivery([])).toEqual({
      merged: 0,
      priced: 0,
      costUsd: 0,
      costPerPullUsd: null,
      medianWorkMs: null,
      medianOpenMs: null,
      pulls: [],
    });
  });

  it('keeps separate work apart and lists the newest merge first', () => {
    const later = pull(2, {
      openedAt: at(6),
      mergedAt: at(8),
      startedAt: at(5),
      costUsd: 1,
    });
    const report = delivery([pull(1), later]);
    expect(report.pulls.map((row) => [row.number, row.costUsd])).toEqual([
      [2, 1],
      [1, 3],
    ]);
    expect(report).toMatchObject({
      merged: 2,
      costUsd: 4,
      costPerPullUsd: 2,
      medianWorkMs: 3.5 * 3_600_000,
      medianOpenMs: 2 * 3_600_000,
    });
  });

  it('shares the cost of pull requests that were open together', () => {
    const together = pull(2, { openedAt: at(3), mergedAt: at(6), costUsd: 1 });
    const mergedNext = pull(3, { openedAt: at(3), mergedAt: at(7), costUsd: null });
    const report = delivery([pull(1, { costUsd: 5 }), together, mergedNext]);
    expect(report.pulls.map((row) => row.costUsd)).toEqual([2, 2, 2]);
  });

  it('leaves an idle pull request opened after the last merge unpriced', () => {
    const idle = pull(2, { openedAt: at(6), mergedAt: at(8), costUsd: null, inWindow: false });
    expect(delivery([pull(1), idle]).pulls.map((row) => row.costUsd)).toEqual([3]);
    const listed = delivery([pull(1), { ...idle, inWindow: true }]);
    expect(listed.pulls.map((row) => row.costUsd)).toEqual([null, 3]);
    expect(listed).toMatchObject({ merged: 2, priced: 1, costPerPullUsd: 3 });
  });

  it('shares across pull requests joined by a longer-lived one', () => {
    const report = delivery([
      pull(1, { openedAt: at(1), mergedAt: at(2), costUsd: 6 }),
      pull(2, { openedAt: at(3), mergedAt: at(4), costUsd: 2 }),
      pull(3, { openedAt: at(1), mergedAt: at(5), costUsd: 1 }),
    ]);
    expect(report.pulls.map((row) => row.costUsd)).toEqual([3, 3, 3]);
  });

  it('has no cost for pull requests whose shared work is partly unpriced', () => {
    const partly = pull(2, { openedAt: at(3), mergedAt: at(6), costUsd: 1, unpricedRuns: 1 });
    const other = pull(3, { conversationId: 'other', costUsd: 2 });
    const report = delivery([pull(1), partly, other]);
    expect(report).toMatchObject({ merged: 3, priced: 1, costPerPullUsd: 2 });
  });

  it('never shares between chats', () => {
    const other = pull(2, { conversationId: 'other', costUsd: 1 });
    expect(delivery([pull(1), other]).pulls.map((row) => row.costUsd)).toEqual([3, 1]);
  });

  it('gives a pull request outside the range its share without listing it', () => {
    const report = delivery([
      pull(1, { inWindow: false, costUsd: 4 }),
      pull(2, { mergedAt: at(5), costUsd: null }),
    ]);
    expect(report).toMatchObject({ merged: 1, costPerPullUsd: 2 });
  });

  it('leaves pull requests without a known cost out of the average', () => {
    const unpriced = pull(2, { conversationId: 'other', costUsd: null, startedAt: null });
    const report = delivery([pull(1), unpriced]);
    expect(report).toMatchObject({ merged: 2, priced: 1, costPerPullUsd: 3 });
    expect(report.pulls.find((row) => row.number === 2)!.workMs).toBeNull();
  });
});
