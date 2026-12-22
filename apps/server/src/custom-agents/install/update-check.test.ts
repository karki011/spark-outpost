import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAgentUpkeep } from './update-check.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('looking after installed agents', () => {
  it('sweeps and checks every hour, goes on after a failure and stops', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sweep = vi.fn(async () => undefined);
    const checkUpdates = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('offline'));
    const upkeep = startAgentUpkeep({ sweep, checkUpdates }, 1000, 100);

    await vi.advanceTimersByTimeAsync(100);
    expect([sweep.mock.calls.length, checkUpdates.mock.calls.length]).toEqual([0, 1]);
    await vi.advanceTimersByTimeAsync(1000);
    expect([sweep.mock.calls.length, checkUpdates.mock.calls.length]).toEqual([1, 2]);

    upkeep.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(checkUpdates).toHaveBeenCalledTimes(2);
  });

  it('does not start a second round while one is running', async () => {
    let finish!: () => void;
    const sweep = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const upkeep = startAgentUpkeep({ sweep, checkUpdates: async () => undefined }, 1000, 9999);

    await vi.advanceTimersByTimeAsync(3500);
    expect(sweep).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sweep).toHaveBeenCalledTimes(2);
    upkeep.stop();
  });
});
