import { describe, expect, it } from 'vitest';
import { estimatePreview, type EstimateInput } from './estimate.ts';

const INPUT: EstimateInput = {
  unread: { chats: 3, messages: 12, chars: 9_000 },
  batchChats: 2,
  batchChars: 60_000,
  promptChars: 1_200,
  provider: 'claude',
  modelLabel: 'Sonnet 5',
  price: { inputPerMillion: 3, outputPerMillion: 15 },
  recorded: null,
};

describe('the preview estimate', () => {
  it('is a floor of the excerpt cost while no label run was recorded', () => {
    const estimate = estimatePreview(INPUT);

    expect(estimate.batches).toBe(2);
    expect(estimate.costBasis).toBe('floor');
    expect(estimate.costUsd).toBeGreaterThan(0);
    expect(estimate.costUsd).toBeLessThan(0.05);
  });

  it('lands within a factor of two of what recorded label runs cost', () => {
    const perRun = 0.041;
    const estimate = estimatePreview({ ...INPUT, recorded: { runs: 4, medianUsd: perRun } });

    expect(estimate.costBasis).toBe('recorded');
    expect(estimate.costUsd).toBeGreaterThanOrEqual(2 * perRun);
    expect(estimate.costUsd).toBeLessThan(2 * 2 * perRun);
  });

  it('uses recorded runs for a model with no price', () => {
    const estimate = estimatePreview({
      ...INPUT,
      price: null,
      recorded: { runs: 1, medianUsd: 0.04 },
    });

    expect(estimate).toMatchObject({ costUsd: 0.08, costBasis: 'recorded' });
  });

  it('gives no figure for a model with no price and no recorded run', () => {
    expect(estimatePreview({ ...INPUT, price: null })).toMatchObject({
      costUsd: null,
      costBasis: null,
    });
  });

  it('costs nothing when every chat is already read', () => {
    const estimate = estimatePreview({
      ...INPUT,
      unread: { chats: 0, messages: 0, chars: 0 },
      recorded: { runs: 4, medianUsd: 0.04 },
    });

    expect(estimate).toMatchObject({ batches: 0, costUsd: 0, costBasis: 'floor' });
  });
});
