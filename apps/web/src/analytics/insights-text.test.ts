import { describe, expect, it } from 'vitest';
import type { Insight } from '@spark-outpost/contracts';
import { insightsSummary, insightText, waitText } from './insights-text.ts';

const base = { sample: 40, minSample: 20, usd: null, basis: null, share: null, chats: [] };

const cache: Insight = {
  ...base,
  id: 'cache_rebuilds',
  state: 'found',
  usd: 0.85,
  basis: 'estimated',
  evidence: {
    rebuilds: 3,
    tokens: 170_000,
    afterIdle: 2,
    afterModelChange: 1,
    other: 0,
    unpriced: 1,
    fromTurnTotals: 0,
  },
};

const effort: Insight = {
  ...base,
  id: 'effort',
  state: 'found',
  usd: 12,
  basis: 'estimated',
  evidence: {
    modelLabel: 'Sonnet 5',
    higher: 'high',
    lower: 'medium',
    higherTurns: 20,
    lowerTurns: 25,
    higherTroubleRate: 0.1,
    lowerTroubleRate: 0.12,
    higherMeanUsd: 1,
    lowerMeanUsd: 0.4,
  },
};

const approvals: Insight = {
  ...base,
  id: 'approval_waits',
  state: 'found',
  evidence: { cards: 42, allowed: 40, medianWaitMs: 45_000, totalWaitMs: 4_320_000 },
};

describe('insight wording', () => {
  it('names why the cache was rebuilt and what could not be priced', () => {
    const text = insightText(cache);
    expect(text.headline).toBe('3 turns rebuilt the prompt cache, writing 170K tokens again.');
    expect(text.details).toEqual([
      'Of these, 2 after a pause longer than the cache is kept and 1 after a model change.',
      'Writing it again cost about $0.85.',
      '1 rebuild could not be priced.',
    ]);
    expect(text.action).toContain('before the cache expires');
  });

  it('puts both effort levels and their trouble rates side by side', () => {
    const text = insightText(effort);
    expect(text.headline).toBe(
      'On Sonnet 5, turns at medium went about as well as turns at high and cost less: $0.40 a turn at medium against $1.00 at high.',
    );
    expect(text.details[0]).toBe(
      'Needed a fix, a revert or got a bad rating: 12% of 25 turns at medium, 10% of 20 turns at high.',
    );
    expect(text.how).toContain('a hint and not as proof');
  });

  it('never suggests a looser mode for approval cards', () => {
    const text = insightText(approvals);
    expect(text.headline).toBe('You answered 42 cards and allowed 40 of them.');
    expect(text.details).toEqual(['Half were answered within 45s; the waits add up to 1h 12m.']);
    expect(text.action).toBeNull();
    expect(text.note).toContain('nothing here changes a mode, a rule or an allow list');
  });

  it('says what a row still needs', () => {
    const text = insightText({ ...effort, state: 'not_enough_data', sample: 7, evidence: null });
    expect(text).toMatchObject({
      headline: 'Needs 20 turns at each of two effort levels of one model. This range has 7.',
      details: [],
      action: null,
    });
  });

  it('sums up the rows', () => {
    const waiting: Insight = { ...effort, state: 'not_enough_data', evidence: null };
    expect(insightsSummary([cache, approvals, waiting])).toBe(
      '2 rows worth a look. 1 row still needs more history.',
    );
    expect(insightsSummary([waiting])).toBe(
      'There is not enough history in this range yet. Rows fill in as you work.',
    );
  });

  it('writes long waits in hours', () => {
    expect(waitText(7_200_000)).toBe('2h');
    expect(waitText(90_000)).toBe('1m 30s');
  });
});
