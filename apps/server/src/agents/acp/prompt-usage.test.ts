import { describe, expect, it } from 'vitest';
import { promptResponseUsage, promptTokens as tokensOf } from './prompt-usage.ts';

const promptTokens = (usage: unknown) => tokensOf(promptResponseUsage({ usage }));

describe('promptTokens', () => {
  it('maps every reported token count from the prompt response', () => {
    expect(
      promptTokens({
        totalTokens: 1600,
        inputTokens: 1000,
        outputTokens: 400,
        thoughtTokens: 200,
        cachedReadTokens: 800,
        cachedWriteTokens: 50,
      }),
    ).toEqual([
      {
        kind: 'tokens',
        tokens: {
          input: 1000,
          output: 400,
          total: 1600,
          cachedRead: 800,
          cachedWrite: 50,
          thought: 200,
        },
      },
    ]);
  });

  it('leaves optional counts empty and derives a missing total', () => {
    expect(promptTokens({ inputTokens: 10, outputTokens: 5, totalTokens: Number.NaN })).toEqual([
      {
        kind: 'tokens',
        tokens: {
          input: 10,
          output: 5,
          total: 15,
          cachedRead: null,
          cachedWrite: null,
          thought: null,
        },
      },
    ]);
  });

  it('ignores missing or malformed usage', () => {
    expect(promptTokens(undefined)).toEqual([]);
    expect(promptTokens(null)).toEqual([]);
    expect(promptTokens('x')).toEqual([]);
    expect(tokensOf(promptResponseUsage(null))).toEqual([]);
    expect(tokensOf(promptResponseUsage('end_turn'))).toEqual([]);
    expect(promptTokens({ inputTokens: -1, outputTokens: 5, totalTokens: 4 })).toEqual([]);
  });
});

describe('the usage of a prompt response', () => {
  it('is read once, with the same rules for every count', () => {
    expect(
      promptResponseUsage({ usage: { inputTokens: 7.4, outputTokens: 3, extra: 'x' } }),
    ).toEqual({
      inputTokens: 7,
      outputTokens: 3,
      totalTokens: null,
      cachedReadTokens: null,
      cachedWriteTokens: null,
      thoughtTokens: null,
    });
    expect(
      promptResponseUsage({
        usage: { totalTokens: -5, inputTokens: -7, outputTokens: Infinity, cachedReadTokens: '9' },
      }),
    ).toEqual({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      cachedReadTokens: null,
      cachedWriteTokens: null,
      thoughtTokens: null,
    });
  });

  it('is nothing when the response carries none', () => {
    expect(promptResponseUsage({ stopReason: 'end_turn' })).toBeNull();
    expect(promptResponseUsage({ usage: null })).toBeNull();
    expect(promptResponseUsage({ usage: 'x' })).toBeNull();
  });
});
