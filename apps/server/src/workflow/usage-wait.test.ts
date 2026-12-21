import { describe, expect, it } from 'vitest';
import {
  laterUsageStop,
  UNKNOWN_RESET_WAIT_MS,
  USAGE_RESUME_NOTE,
  usageWaitUntil,
  waitsOutUsageLimits,
  withUsageResumeNote,
} from './usage-wait.ts';
import type { RunInput } from './run-input.ts';

const NOW = new Date('2026-12-20T12:00:00.000Z');

function candidate(overrides: Partial<RunInput> = {}) {
  return { parentRunId: null, assistant: false, workflowLane: false, chatAsk: null, ...overrides };
}

function task(kind: 'task' | 'message' | 'report' | 'wrap_up') {
  return { id: 'ask', kind, fromTitle: 'Camp', wantsReply: true, noReply: false } as const;
}

describe('which runs wait out a usage limit', () => {
  it('waits for a thread’s task run and a workflow run', () => {
    expect(waitsOutUsageLimits(candidate({ chatAsk: task('task') }))).toBe(true);
    expect(waitsOutUsageLimits(candidate({ workflowLane: true }))).toBe(true);
  });

  it('never waits for the user’s own turn or a message from another chat', () => {
    expect(waitsOutUsageLimits(candidate())).toBe(false);
    expect(waitsOutUsageLimits(candidate({ chatAsk: task('message') }))).toBe(false);
    expect(waitsOutUsageLimits(candidate({ chatAsk: task('report') }))).toBe(false);
    expect(waitsOutUsageLimits(candidate({ chatAsk: task('wrap_up') }))).toBe(false);
  });

  it('never waits for a child run or Ask Spark', () => {
    expect(waitsOutUsageLimits(candidate({ parentRunId: 'parent', workflowLane: true }))).toBe(
      false,
    );
    expect(waitsOutUsageLimits(candidate({ assistant: true, chatAsk: task('task') }))).toBe(false);
  });
});

describe('when a held run resumes', () => {
  it('resumes at the plan window’s reset', () => {
    const reset = '2026-12-20T14:05:00.000Z';
    expect(usageWaitUntil(reset, 0, NOW)?.toISOString()).toBe(reset);
  });

  it('waits 15 minutes when no reset is known or the known one has passed', () => {
    const later = new Date(NOW.getTime() + UNKNOWN_RESET_WAIT_MS).toISOString();
    expect(usageWaitUntil(null, 0, NOW)?.toISOString()).toBe(later);
    expect(usageWaitUntil('2026-12-20T11:00:00.000Z', 1, NOW)?.toISOString()).toBe(later);
    expect(usageWaitUntil('not a time', 1, NOW)?.toISOString()).toBe(later);
  });

  it('stops waiting after three waits in a row', () => {
    expect(usageWaitUntil(null, 2, NOW)).not.toBeNull();
    expect(usageWaitUntil(null, 3, NOW)).toBeNull();
  });
});

describe('which usage limit a workflow holds for', () => {
  const stop = (resetsAt: string | null) => ({ agentName: 'Claude', resetsAt, worked: false });
  const soon = stop('2026-12-20T12:05:00.000Z');
  const late = stop('2026-12-20T13:00:00.000Z');
  const unknown = stop(null);

  it('holds for the later of two known resets', () => {
    expect(laterUsageStop(soon, late, NOW)).toBe(late);
    expect(laterUsageStop(late, soon, NOW)).toBe(late);
  });

  it('reads an unknown reset as 15 minutes from now', () => {
    expect(laterUsageStop(soon, unknown, NOW)).toBe(unknown);
    expect(laterUsageStop(unknown, soon, NOW)).toBe(unknown);
    expect(laterUsageStop(late, unknown, NOW)).toBe(late);
    expect(laterUsageStop(unknown, late, NOW)).toBe(late);
  });

  it('takes the first limit when nothing is held yet', () => {
    expect(laterUsageStop(null, soon, NOW)).toBe(soon);
  });
});

describe('the note a resumed turn carries', () => {
  const input = { prompt: 'Build the importer.' } as RunInput;

  it('tells the agent to continue when it had already worked', () => {
    expect(withUsageResumeNote(input, { waits: 1, resume: true, prompt: null }).prompt).toBe(
      `${USAGE_RESUME_NOTE}\n\nBuild the importer.`,
    );
  });

  it('just starts the turn when nothing had run yet or it never waited', () => {
    expect(withUsageResumeNote(input, { waits: 1, resume: false, prompt: null })).toBe(input);
    expect(withUsageResumeNote(input, { waits: 0, resume: true, prompt: null })).toBe(input);
  });
});
