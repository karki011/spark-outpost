import { describe, expect, it } from 'vitest';
import type { WorkflowRun, WorkflowRunStep } from '@spark-outpost/contracts';
import { previousRunLines } from './previous-runs.ts';

function stepOf(stepId: string, note: string | null, dependsOn: string[] = []): WorkflowRunStep {
  return {
    stepId,
    sparkId: '00000000-0000-4000-8000-000000000001',
    dependsOn,
    state: 'succeeded',
    runId: `run-${stepId}`,
    note,
    outcome: null,
    notChecked: [],
    refused: [],
    startedAt: null,
    finishedAt: null,
  };
}

function runOf(status: WorkflowRun['status'], steps: WorkflowRunStep[]): WorkflowRun {
  return {
    id: 'w1',
    workflowId: 'watch',
    workflowName: 'Watch',
    kind: 'run',
    source: 'schedule',
    status,
    conversationId: 'c1',
    pull: null,
    runId: 'r1',
    reportMessageId: null,
    stoppedBy: null,
    steps,
    spend: { tokens: 0, costUsd: null, costSource: null },
    startedAt: '2026-12-11T09:30:12.000Z',
    finishedAt: null,
  };
}

describe('previousRunLines', () => {
  it('keeps the last steps’ finding lines and drops every other word of the replies', () => {
    const run = runOf('succeeded', [
      stepOf('read', '[High] An early guess\nlots of notes'),
      stepOf('verdict', 'Summary prose\n[Medium] Disk is 90% full', ['read']),
    ]);
    expect(previousRunLines([run])).toEqual([
      '2026-12-11 09:30 UTC: finished with 1 finding:',
      '[Medium] Disk is 90% full (verdict)',
    ]);
  });

  it('gives a clean, reported, failed, stopped or unknown run one line with its time and no reply', () => {
    const reported = runOf('succeeded', [stepOf('check', 'Prose about a problem')]);
    const lines = previousRunLines([
      runOf('succeeded', [stepOf('check', 'No findings.')]),
      { ...reported, reportMessageId: 'm1' },
      runOf('failed', [stepOf('check', 'secret stack trace')]),
      runOf('cancelled', []),
      runOf('outcome_unknown', []),
    ]);
    expect(lines).toEqual([
      '2026-12-11 09:30 UTC: finished with no findings.',
      '2026-12-11 09:30 UTC: finished; its report went to this chat’s agent.',
      '2026-12-11 09:30 UTC: stopped before it finished.',
      '2026-12-11 09:30 UTC: was stopped.',
      '2026-12-11 09:30 UTC: its outcome is unknown.',
    ]);
  });

  it('shortens a very long finding line', () => {
    const long = `[Low] ${'word '.repeat(200)}`;
    const [, finding] = previousRunLines([runOf('succeeded', [stepOf('check', long)])]);
    expect(finding!.length).toBeLessThanOrEqual(400);
  });
});
