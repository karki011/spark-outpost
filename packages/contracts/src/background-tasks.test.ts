import { describe, expect, it } from 'vitest';
import { outputSummary, plainOutputLines } from './background-output-summary.ts';
import {
  BACKGROUND_TASK,
  applyBackgroundTaskEvent,
  exitCodeOf,
  type BackgroundTask,
} from './background-tasks.ts';
import { EventType, type RunEvent } from './run-events.ts';

const task: BackgroundTask = {
  id: 'b7x',
  title: 'Run the database tests',
  command: 'pnpm test:db',
  state: 'running',
  canStop: true,
  hasOutput: true,
  startedAt: 1_000,
};

const custom = (value: unknown): RunEvent => ({
  type: EventType.CUSTOM,
  name: BACKGROUND_TASK,
  value,
});

describe('background task fold', () => {
  it('adds a task, replaces it on change and ignores bad values', () => {
    const added = applyBackgroundTaskEvent([], custom(task));
    const ended = applyBackgroundTaskEvent(
      added,
      custom({ ...task, state: 'completed', canStop: false, endedAt: 2_000 }),
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]!.state).toBe('completed');
    expect(applyBackgroundTaskEvent(ended, custom({ id: 3 }))).toBe(ended);
  });

  it('marks tasks still running as stopped when the run ends', () => {
    const open = applyBackgroundTaskEvent([], custom(task));
    const cancelled = applyBackgroundTaskEvent(open, {
      type: EventType.RUN_FINISHED,
      threadId: 't',
      runId: 'r',
      timestamp: 5_000,
    } as RunEvent);
    expect(cancelled[0]).toMatchObject({ state: 'stopped', canStop: false, endedAt: 5_000 });
  });

  it('reads the exit code from the summary only when it names one', () => {
    expect(exitCodeOf('Background command completed (exit code 0)')).toBe(0);
    expect(exitCodeOf('Background command failed (exit code 127)')).toBe(127);
    expect(exitCodeOf('Stopped')).toBeUndefined();
    expect(exitCodeOf(undefined)).toBeUndefined();
  });
});

describe('output summary', () => {
  it('reads a vitest result', () => {
    const lines = [
      ' Test Files  2 failed | 141 passed (143)',
      '      Tests  2 failed | 528 passed (530)',
    ];
    expect(outputSummary(lines)).toEqual({ text: '2 failed, 528 passed of 530 tests' });
  });

  it('counts playwright progress with a bar', () => {
    expect(outputSummary(['[412/530] › chat.spec.ts:12 keeps the draft'])).toEqual({
      text: '412 of 530 tests',
      done: 412,
      total: 530,
    });
  });

  it('counts gh pr checks', () => {
    const lines = ['lint\tpass\t4m\turl', 'unit\tpass\t6m\turl', 'browser\tpending\t0\turl'];
    expect(outputSummary(lines)).toEqual({
      text: 'Checks: 2 passing · 1 pending',
      done: 2,
      total: 3,
    });
  });

  it('names the address a dev server is ready on', () => {
    expect(outputSummary(['  ➜  Local:   http://localhost:5173/'])?.text).toBe(
      'Ready on localhost:5173',
    );
  });

  it('falls back to the last line, with a bar only for a real count', () => {
    expect(outputSummary(['building', 'copied 3 of 9 files', ''])).toEqual({
      text: 'copied 3 of 9 files',
      done: 3,
      total: 9,
    });
    expect(outputSummary(['done in 2s'])).toEqual({ text: 'done in 2s' });
    expect(outputSummary(['', ' '])).toBeNull();
  });

  it('strips colour codes and keeps the last frame of a redrawn line', () => {
    expect(plainOutputLines('\u001b[1mbold\u001b[0m\n10%\r50%\r')).toEqual(['bold', '50%']);
  });
});
