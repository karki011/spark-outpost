import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../persistence/db.ts';
import { ActiveWork } from '../diagnostics/event-loop-lag.ts';
import { FIRST_PRUNE_MS, schedulePrune, type StartupPrune } from './startup-prune.ts';

const HOUR = 60 * 60 * 1000;

function options(reported: string[]): StartupPrune {
  return {
    db: {} as Db,
    workspaceId: 'workspace',
    auditRetentionDays: 90,
    report: (message, error) => reported.push(`${message}: ${(error as Error).message}`),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('pruning old rows every hour', () => {
  it('waits before the first prune so it does not compete with launch', async () => {
    const prune = vi.fn(() => Promise.resolve());
    const schedule = schedulePrune(options([]), HOUR, prune);
    expect(prune).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(FIRST_PRUNE_MS);
    expect(prune).toHaveBeenCalledTimes(1);
    schedule.stop();
  });

  it('names the prune as running work while it runs', async () => {
    const work = new ActiveWork();
    const schedule = schedulePrune({ ...options([]), work }, HOUR, () => Promise.resolve(), 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(work.takeRecent()).toEqual(['hourly prune']);
    expect(work.takeRecent()).toEqual([]);
    schedule.stop();
  });

  it('prunes once at start and again every hour until stopped', async () => {
    const prune = vi.fn(() => Promise.resolve());
    const schedule = schedulePrune(options([]), HOUR, prune, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(prune).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(HOUR);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(prune).toHaveBeenCalledTimes(3);

    schedule.stop();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(prune).toHaveBeenCalledTimes(3);
  });

  it('never starts a run while the previous one is still going', async () => {
    let finish: () => void = () => undefined;
    const prune = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const schedule = schedulePrune(options([]), HOUR, prune, 0);

    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(prune).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(prune).toHaveBeenCalledTimes(2);
    schedule.stop();
  });

  it('reports a failed run and keeps the schedule going', async () => {
    const reported: string[] = [];
    const prune = vi
      .fn<(options: StartupPrune) => Promise<void>>()
      .mockRejectedValueOnce(new Error('database restarting'))
      .mockResolvedValue(undefined);
    const schedule = schedulePrune(options(reported), HOUR, prune, 0);

    await vi.advanceTimersByTimeAsync(HOUR);

    expect(reported).toEqual(['Could not prune old rows: database restarting']);
    expect(prune).toHaveBeenCalledTimes(2);
    schedule.stop();
  });
});
