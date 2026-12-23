import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIRST_WORDS_LIMIT_MS, firstWords, needsFirstWords } from './first-words.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function waiting(started: () => boolean, signal = new AbortController().signal) {
  const state: { over: boolean; send?: boolean } = { over: false };
  void firstWords(started, signal).then((send) => {
    state.over = true;
    state.send = send;
  });
  return state;
}

describe('a message sent before Codex has written anything', () => {
  it('waits only for the Codex model that answers just the newest message', () => {
    expect(needsFirstWords({ repoStyle: 'codex' }, 'gpt-6-luna')).toBe(true);
    expect(needsFirstWords({ repoStyle: 'codex' }, 'gpt-6-sol')).toBe(false);
    expect(needsFirstWords({ repoStyle: 'codex' }, null)).toBe(false);
    expect(needsFirstWords({ repoStyle: 'claude' }, 'luna')).toBe(false);
  });

  it('goes on once Codex has started, and at once when it already had', async () => {
    let started = false;
    const held = waiting(() => started);
    const free = waiting(() => true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect([held.over, free.over]).toEqual([false, true]);
    started = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(held.over).toBe(true);
  });

  it('never waits past the limit, and does not send after a stop', async () => {
    const stop = new AbortController();
    const stopped = waiting(() => false, stop.signal);
    const silent = waiting(() => false);
    stop.abort();
    await vi.advanceTimersByTimeAsync(100);
    expect([stopped.over, silent.over]).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(FIRST_WORDS_LIMIT_MS);
    expect(silent.over).toBe(true);
    expect([stopped.send, silent.send]).toEqual([false, true]);
  });
});
