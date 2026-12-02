import type { BackgroundTask } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import {
  announcement,
  endSummary,
  freshness,
  shownCommand,
  tallyLine,
  tookLine,
} from './task-view.ts';

const task = (change: Partial<BackgroundTask> = {}): BackgroundTask => ({
  id: 'b7x',
  title: 'Run the database tests',
  command: 'pnpm test:db',
  state: 'running',
  canStop: true,
  hasOutput: true,
  startedAt: 0,
  ...change,
});

describe('background task view', () => {
  it('tallies tasks by state in a fixed order', () => {
    const tasks = [task({ state: 'failed' }), task(), task({ state: 'completed' }), task()];
    expect(tallyLine(tasks)).toBe('2 running · 1 finished · 1 failed');
  });

  it('says how fresh the output is and warns after three quiet minutes, while running only', () => {
    expect(freshness(8_000, true)).toEqual({ text: 'Last output 8 s ago', quiet: false });
    expect(freshness(4 * 60_000, true)).toEqual({ text: 'No output for 4m', quiet: true });
    expect(freshness(4 * 60_000, false)).toBeNull();
    expect(freshness(null, true)).toBeNull();
  });

  it('keeps an agent summary but drops one that only restates the end', () => {
    expect(
      endSummary(task({ summary: 'Background command "pnpm test:db" completed (exit code 0)' })),
    ).toBeNull();
    expect(endSummary(task({ summary: 'All three pass.' }))).toBe('All three pass.');
  });

  it('shows the command only when it differs from the title, and how long an ended task took', () => {
    expect(shownCommand(task({ command: 'Run the database tests' }))).toBeNull();
    expect(shownCommand(task())).toBe('pnpm test:db');
    expect(tookLine(task({ endedAt: 48_000 }))).toBe('took 48s');
    expect(tookLine(task())).toBeNull();
  });

  it('announces starts and ends, never output', () => {
    expect(announcement(new Map(), [task()])).toBe('Started Run the database tests.');
    expect(announcement(new Map([['b7x', 'running']]), [task({ state: 'failed' })])).toBe(
      'Run the database tests: failed.',
    );
    expect(announcement(new Map([['b7x', 'running']]), [task()])).toBeNull();
  });
});
