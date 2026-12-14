import { describe, expect, it } from 'vitest';
import type { MemoryPreviewEstimate } from '@spark-outpost/contracts';
import { estimateLine } from './history-words.ts';

const ESTIMATE: MemoryPreviewEstimate = {
  chats: 3,
  batches: 2,
  inputTokens: 3015,
  outputTokens: 360,
  costUsd: 0.01635,
  costBasis: 'floor',
  provider: 'claude',
  modelLabel: 'Sonnet 5',
};

describe('the estimate line', () => {
  it('calls an excerpt-only figure a floor and says why the run costs more', () => {
    expect(estimateLine(ESTIMATE)).toBe(
      'At least about $0.02 for 2 requests to Sonnet 5 (about 3,375 tokens of excerpts). The first run usually costs more, because the agent’s own instructions are sent too.',
    );
  });

  it('names recorded requests as the source when earlier runs were recorded', () => {
    expect(estimateLine({ ...ESTIMATE, costUsd: 0.09635, costBasis: 'recorded' })).toBe(
      'About $0.10 for 2 requests to Sonnet 5, going by what Spark recorded for earlier requests like these.',
    );
  });

  it('says so when Spark has no price for the model', () => {
    const line = estimateLine({ ...ESTIMATE, costUsd: null, costBasis: null });
    expect(line).toContain('Spark has no price for this model');
    expect(line).toContain('3,375 tokens of excerpts in 2 requests to Sonnet 5');
    expect(line).not.toContain('$');
  });

  it('needs no model when every chat is already read', () => {
    expect(estimateLine({ ...ESTIMATE, chats: 0, batches: 0, costUsd: 0 })).toBe(
      'Every chat in this range is already read. No model is needed.',
    );
  });
});
