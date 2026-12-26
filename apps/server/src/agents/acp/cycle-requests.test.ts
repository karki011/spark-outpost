import { describe, expect, it } from 'vitest';
import type { RequestUsage } from '../../providers/provider.ts';
import { requestsBeforePrompt } from './cycle-requests.ts';
import { promptResponseUsage } from './prompt-usage.ts';
import { createTurnTokens } from './turn-tokens.ts';

const request = (key: string, cachedRead: number, cachedWrite: number): RequestUsage => ({
  key,
  model: 'claude-haiku-5-5',
  input: 2,
  output: 8,
  cachedRead,
  cachedWrite,
  buckets: null,
});
const answered = (inputTokens: number, cachedReadTokens: number, cachedWriteTokens: number) =>
  promptResponseUsage({
    usage: {
      inputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      outputTokens: 100,
      totalTokens: inputTokens + cachedReadTokens + cachedWriteTokens + 100,
    },
  });
const cycle = request('cycle', 7_710, 407);
const reply = request('reply', 8_117, 454);
const keys = (requests: readonly RequestUsage[]) => requests.map(({ key }) => key);

describe('the requests of the work a prompt arrived in', () => {
  it('are left out when the answer to the prompt already counts them', () => {
    expect(requestsBeforePrompt([cycle, reply], answered(4, 15_827, 861))).toEqual([]);
  });

  it('are kept when the answer counts only its own request', () => {
    expect(keys(requestsBeforePrompt([cycle, reply], answered(2, 8_117, 454)))).toEqual(['cycle']);
  });

  it('are kept when the answer reports more input than its own request logged', () => {
    expect(keys(requestsBeforePrompt([cycle, reply], answered(1_577, 8_117, 454)))).toEqual([
      'cycle',
    ]);
  });

  it('are all kept when the answer made no request or reported no usage', () => {
    expect(keys(requestsBeforePrompt([cycle], answered(0, 0, 0)))).toEqual(['cycle']);
    expect(keys(requestsBeforePrompt([cycle], null))).toEqual(['cycle']);
  });

  it('are counted once when the answer reports its tokens without a total', () => {
    const only: RequestUsage = { ...request('only', 0, 0), input: 7, output: 3 };
    const response = { usage: { inputTokens: 7, outputTokens: 3 } };
    const before = requestsBeforePrompt([only], promptResponseUsage(response));
    expect(before).toEqual([]);
    const tokens = createTurnTokens(false);
    tokens.addCycle(before, 0);
    expect(tokens.add(response, 0)).toMatchObject([{ tokens: { input: 7, output: 3, total: 10 } }]);
  });
});
