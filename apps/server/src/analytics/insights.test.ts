import { describe, expect, it } from 'vitest';
import type { ModelPrice } from '../usage/prices.ts';
import type { ApprovalFact, InsightTurn } from './insight-facts.ts';
import { buildInsights, rankInsights } from './insights.ts';
import { cacheRebuildInsight, contextWeightInsight } from './insights-cost.ts';
import { approvalWaitInsight, effortInsight, failureLoopInsight } from './insights-habits.ts';

const START = Date.parse('2026-12-01T10:00:00Z');
let serial = 0;

function turn(overrides: Partial<InsightTurn> = {}): InsightTurn {
  serial += 1;
  return {
    id: `run-${serial}`,
    conversationId: 'chat-a',
    title: 'Chat A',
    listed: true,
    at: new Date(START + serial * 60_000),
    finishedAt: null,
    failed: false,
    provider: 'claude',
    model: 'model-x',
    modelLabel: 'Model X',
    effort: null,
    contextUsed: null,
    contextSize: null,
    costUsd: 0.1,
    inputTokens: null,
    cachedReadTokens: null,
    cachedWriteTokens: null,
    error: null,
    bad: false,
    reverted: false,
    corrected: false,
    reAsked: false,
    cache: null,
    ...overrides,
  };
}

const many = <T>(n: number, make: (index: number) => T): T[] =>
  Array.from({ length: n }, (_, index) => make(index));

const price: ModelPrice = {
  provider: 'claude',
  model: 'model-x',
  inputPerMillion: 4,
  cachedInputPerMillion: 0.4,
  outputPerMillion: 20,
  cacheOutsideInput: true,
  cacheWritePerMillion: 5,
};

function cached(minute: number, firstWrite: number, extra: Partial<InsightTurn> = {}) {
  const at = new Date(START + minute * 60_000);
  return turn({
    at,
    cache: { firstWrite, lastContext: 100_000, lastAt: at, model: 'model-x', ttlSeconds: 300 },
    ...extra,
  });
}

describe('cache rebuilds', () => {
  it('prices each rebuild and names why the cache was cold', () => {
    const warm = many(20, (index) => cached(index, 2_000));
    const idle = cached(90, 90_000);
    const switched = cached(91, 80_000, {
      cache: {
        firstWrite: 80_000,
        lastContext: 100_000,
        lastAt: new Date(START + 91 * 60_000),
        model: 'model-y',
        ttlSeconds: 300,
      },
    });
    const insight = cacheRebuildInsight([...warm, idle, switched], 10, () => price);
    expect(insight.state).toBe('found');
    expect(insight.sample).toBe(21);
    expect(insight.evidence).toEqual({
      rebuilds: 2,
      tokens: 170_000,
      afterIdle: 1,
      afterModelChange: 1,
      other: 0,
      unpriced: 0,
      fromTurnTotals: 0,
    });
    expect(insight.usd).toBeCloseTo((170_000 * 5) / 1_000_000, 6);
    expect(insight.basis).toBe('estimated');
    expect(insight.share).toBeCloseTo(0.085, 3);
    expect(insight.chats).toEqual([
      { conversationId: 'chat-a', title: 'Chat A', count: 2, usd: 0.85 },
    ]);
  });

  it('never compares the first turn of one chat with another chat', () => {
    const first = many(12, (index) => cached(index, 2_000));
    const second = many(12, (index) =>
      cached(100 + index, index === 0 ? 95_000 : 2_000, { conversationId: 'chat-b' }),
    );
    const insight = cacheRebuildInsight([...first, ...second], 5, () => price);
    expect(insight).toMatchObject({ state: 'clear', sample: 22, usd: null, basis: null });
  });

  it('counts a rebuild it cannot price without inventing a cost', () => {
    const turns = [...many(21, (index) => cached(index, 2_000)), cached(200, 90_000)];
    const insight = cacheRebuildInsight(turns, 5, () => null);
    expect(insight).toMatchObject({ state: 'found', usd: null, basis: null, share: null });
    expect(insight.evidence.unpriced).toBe(1);
  });

  it('falls back to turn totals for an agent that sends no cache record', () => {
    const codexPrice: ModelPrice = {
      provider: 'codex',
      model: 'model-x',
      inputPerMillion: 2,
      cachedInputPerMillion: 0.2,
      outputPerMillion: 10,
    };
    const codex = (minute: number, input: number, cachedRead: number) =>
      turn({
        provider: 'codex',
        at: new Date(START + minute * 60_000),
        finishedAt: new Date(START + (minute + 1) * 60_000),
        contextUsed: 100_000,
        contextSize: 400_000,
        inputTokens: input,
        cachedReadTokens: cachedRead,
      });
    const warm = many(21, (index) => codex(index * 5, 120_000, 110_000));
    const coldAfterBreak = codex(400, 130_000, 5_000);
    const bigReadNoBreak = codex(405, 260_000, 100_000);
    const insight = cacheRebuildInsight(
      [...warm, coldAfterBreak, bigReadNoBreak],
      10,
      () => codexPrice,
    );
    expect(insight).toMatchObject({ state: 'found', sample: 22, basis: 'estimated' });
    expect(insight.evidence).toMatchObject({
      rebuilds: 1,
      tokens: 100_000,
      afterIdle: 1,
      fromTurnTotals: 1,
      unpriced: 0,
    });
    expect(insight.usd).toBeCloseTo((100_000 * 1.8) / 1_000_000, 6);
  });

  it('waits for enough comparable turns', () => {
    const insight = cacheRebuildInsight([cached(0, 2_000), cached(60, 90_000)], 1, () => price);
    expect(insight).toMatchObject({ state: 'not_enough_data', sample: 1, minSample: 20 });
  });
});

describe('context weight', () => {
  const light = () => turn({ contextUsed: 20_000, contextSize: 200_000 });
  const heavy = () => turn({ contextUsed: 150_000, contextSize: 200_000, costUsd: 0.5 });

  it('measures what turns in a nearly full context cost', () => {
    const insight = contextWeightInsight([...many(18, light), ...many(4, heavy), turn()], 4);
    expect(insight).toMatchObject({
      state: 'found',
      sample: 22,
      usd: 2,
      basis: 'measured',
      share: 0.5,
      evidence: { heavyTurns: 4, threshold: 0.6 },
    });
  });

  it('is clear when few turns run heavy', () => {
    const insight = contextWeightInsight([...many(30, light), heavy()], 4);
    expect(insight).toMatchObject({ state: 'clear', usd: 0.5 });
  });
});

describe('effort', () => {
  const efforts = () => ['low', 'medium', 'high'];
  const at = (effort: string, costUsd: number, extra: Partial<InsightTurn> = {}) =>
    turn({ effort, costUsd, ...extra });

  it('finds a lower effort that went as well for less', () => {
    const turns = [
      ...many(20, (index) => at('high', 1, { corrected: index < 2 })),
      ...many(25, (index) => at('medium', 0.4, { bad: index < 3 })),
      ...many(3, () => at('low', 0.1)),
    ];
    const insight = effortInsight(turns, 40, efforts);
    expect(insight).toMatchObject({
      state: 'found',
      sample: 20,
      basis: 'estimated',
      evidence: {
        modelLabel: 'Model X',
        higher: 'high',
        lower: 'medium',
        higherTurns: 20,
        lowerTurns: 25,
        higherTroubleRate: 0.1,
        lowerTroubleRate: 0.12,
        higherMeanUsd: 1,
        lowerMeanUsd: 0.4,
      },
    });
    expect(insight.usd).toBeCloseTo(12, 6);
    expect(insight.share).toBe(0.3);
  });

  it('is clear when the lower effort went worse', () => {
    const turns = [
      ...many(20, () => at('high', 1)),
      ...many(20, (index) => at('medium', 0.4, { reverted: index < 6 })),
    ];
    const insight = effortInsight(turns, 30, efforts);
    expect(insight).toMatchObject({ state: 'clear', usd: null, chats: [] });
    expect(insight.evidence?.lowerTroubleRate).toBe(0.3);
  });

  it('needs enough turns at two efforts of one model', () => {
    const turns = [
      ...many(40, () => at('high', 1)),
      ...many(7, () => at('medium', 0.4)),
      ...many(30, () => at('medium', 0.4, { model: 'model-z' })),
    ];
    expect(effortInsight(turns, 30, efforts)).toMatchObject({
      state: 'not_enough_data',
      sample: 7,
      evidence: null,
    });
  });
});

describe('failure loops', () => {
  it('counts three troubled turns in a row and what came after the second', () => {
    const calm = many(20, () => turn());
    const loop = [
      turn({ conversationId: 'chat-b', title: 'Chat B', corrected: true, costUsd: 1 }),
      turn({ conversationId: 'chat-b', title: 'Chat B', reAsked: true, costUsd: 1 }),
      turn({ conversationId: 'chat-b', title: 'Chat B', failed: true, error: 'boom', costUsd: 2 }),
      turn({ conversationId: 'chat-b', title: 'Chat B', reverted: true, costUsd: 3 }),
    ];
    const insight = failureLoopInsight([...calm, ...loop], 10);
    expect(insight).toMatchObject({
      state: 'found',
      usd: 5,
      basis: 'measured',
      share: 0.5,
      evidence: { loops: 1, turns: 4, turnsAfterSecond: 2, length: 3 },
      chats: [{ conversationId: 'chat-b', title: 'Chat B', count: 1, usd: 5 }],
    });
  });

  it('does not blame a rate limit or a full context on the prompt', () => {
    const limited = many(4, () => turn({ failed: true, error: 'HTTP 429 rate limit exceeded' }));
    const insight = failureLoopInsight([...many(20, () => turn()), ...limited], 3);
    expect(insight).toMatchObject({ state: 'clear', usd: null });
  });
});

describe('approval waits', () => {
  const card = (allowed: boolean, waitMs: number): ApprovalFact => ({
    conversationId: 'chat-a',
    title: 'Chat A',
    listed: true,
    allowed,
    waitMs,
  });

  it('reports cards the user nearly always allowed and never a saving', () => {
    const cards = [...many(19, () => card(true, 60_000)), card(false, 120_000)];
    expect(approvalWaitInsight(cards)).toMatchObject({
      state: 'found',
      sample: 20,
      usd: null,
      share: null,
      evidence: { cards: 20, allowed: 19, medianWaitMs: 60_000, totalWaitMs: 1_260_000 },
    });
  });

  it('is clear when a real share of cards is denied', () => {
    const cards = [...many(15, () => card(true, 1_000)), ...many(5, () => card(false, 1_000))];
    expect(approvalWaitInsight(cards).state).toBe('clear');
  });
});

describe('the report', () => {
  it('lists findings by cost, then clear rows, then rows without enough data', () => {
    const { insights, totalUsd } = buildInsights([], []);
    expect(totalUsd).toBe(0);
    expect(insights.every((insight) => insight.state === 'not_enough_data')).toBe(true);
    const ranked = rankInsights([
      { ...insights[0]!, state: 'clear' },
      { ...insights[1]!, state: 'found', usd: 1 },
      { ...insights[2]!, state: 'not_enough_data' },
      { ...insights[3]!, state: 'found', usd: 4 },
    ]);
    expect(ranked.map((insight) => [insight.state, insight.usd])).toEqual([
      ['found', 4],
      ['found', 1],
      ['clear', null],
      ['not_enough_data', null],
    ]);
  });

  it('keeps hidden chats out of the links', () => {
    const hidden = many(25, (index) =>
      turn({ listed: false, contextUsed: index < 10 ? 190_000 : 10_000, contextSize: 200_000 }),
    );
    expect(contextWeightInsight(hidden, 1)).toMatchObject({ state: 'found', chats: [] });
  });
});
