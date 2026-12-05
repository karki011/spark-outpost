import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wakeableSleep } from './wakeable-sleep.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

describe('the worker’s sleep between polls', () => {
  it('ends early when woken, and otherwise after the poll time', async () => {
    const pause = wakeableSleep();
    const woken = pause.sleep(5_000);
    pause.wake();
    expect(await settled(woken)).toBe(true);
    const timed = pause.sleep(5_000);
    expect(await settled(timed)).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await settled(timed)).toBe(true);
  });

  it('does not sleep after a wake that arrived while the loop was working', async () => {
    const pause = wakeableSleep();
    pause.wake();
    expect(await settled(pause.sleep(5_000))).toBe(true);
  });

  it('does not sleep after a wake that arrived between two sleeps', async () => {
    const pause = wakeableSleep();
    const first = pause.sleep(5_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await settled(first)).toBe(true);
    pause.wake();
    expect(await settled(pause.sleep(5_000))).toBe(true);
  });

  it('skips one sleep for any number of wakes, then sleeps again', async () => {
    const pause = wakeableSleep();
    pause.wake();
    pause.wake();
    expect(await settled(pause.sleep(5_000))).toBe(true);
    expect(await settled(pause.sleep(5_000))).toBe(false);
  });

  it('a wake that ended a sleep does not skip the next one', async () => {
    const pause = wakeableSleep();
    const first = pause.sleep(5_000);
    pause.wake();
    expect(await settled(first)).toBe(true);
    expect(await settled(pause.sleep(5_000))).toBe(false);
  });
});
