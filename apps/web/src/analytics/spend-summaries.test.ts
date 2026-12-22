import { describe, expect, it } from 'vitest';
import type { AnalyticsSpend, Delivery } from '@spark-outpost/contracts';
import { deliverySummary, spanText } from './spend-summaries.ts';

const HOUR_MS = 3_600_000;

const summary = (overrides: Partial<Delivery>) =>
  deliverySummary({
    delivery: { merged: 0, priced: 0, costUsd: 0, costPerPullUsd: null, ...overrides },
  } as AnalyticsSpend);

describe('merged pull request text', () => {
  it('writes long spans in days', () => {
    expect([null, 5 * 60_000, 3.5 * HOUR_MS, 48 * HOUR_MS, 75 * HOUR_MS].map(spanText)).toEqual([
      '—',
      '5m',
      '3h 30m',
      '2d',
      '3d 3h',
    ]);
  });

  it('says how many pull requests merged, their cost and what is left out', () => {
    expect(summary({})).toBe('No pull request from your chats was merged in this range.');
    expect(summary({ merged: 1 })).toBe(
      '1 pull request from your chats merged. None has a complete cost.',
    );
    expect(summary({ merged: 3, priced: 2, costPerPullUsd: 1.5 })).toBe(
      '3 pull requests from your chats merged. Each cost $1.50 on average. 1 had no complete cost and is left out.',
    );
  });
});
