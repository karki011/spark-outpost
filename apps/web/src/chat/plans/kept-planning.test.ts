import { describe, expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { approval as command } from '../approvals/test-approval.ts';
import { askedCalls, askedStepKeys } from '../rows/asked-steps.ts';
import type { StepView } from '../run-projection.ts';
import { keptPlanning, keptPlanningText, turnsRevisedByMessage } from './kept-planning.ts';

const plan: Approval = {
  ...command,
  kind: 'other',
  title: 'Approve Plan',
  payload: { ...command.payload, command: null, plan: '# Add CSV export' },
  options: [
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};
const kept: Approval = { ...plan, status: 'denied', decidedBy: 'user', decisionOptionId: 'reject' };

describe('which answered card reads as a quiet kept-planning row', () => {
  it('is a plan the user sent back', () => {
    expect(keptPlanning(kept)).toBe(true);
  });

  it('is not a waiting or approved plan, or one nobody answered', () => {
    expect(keptPlanning(plan)).toBe(false);
    expect(keptPlanning({ ...plan, status: 'allowed', decidedBy: 'user' })).toBe(false);
    expect(keptPlanning({ ...plan, status: 'expired', decidedBy: 'timeout' })).toBe(false);
    expect(keptPlanning({ ...plan, status: 'cancelled', decidedBy: 'stop' })).toBe(false);
    expect(keptPlanning({ ...plan, status: 'denied', decidedBy: 'policy' })).toBe(false);
  });

  it('is not a denied command', () => {
    expect(keptPlanning({ ...command, status: 'denied', decidedBy: 'user' })).toBe(false);
  });
});

describe('which kept plan the user’s queued message revised', () => {
  const turn = (id: string, extra: object = {}) => ({ id, parentRunId: null, ...extra });

  it('is the turn followed by a turn a queued change started', () => {
    const asked = { queuedPlanChange: true };
    const runs = [turn('a'), turn('b', asked), turn('c', asked)];
    expect([...turnsRevisedByMessage(runs)]).toEqual(['a', 'b']);
  });

  it('is none when the next turn asked for no change, or there is none', () => {
    expect(turnsRevisedByMessage([turn('a'), turn('b')]).size).toBe(0);
    expect(turnsRevisedByMessage([turn('a')]).size).toBe(0);
  });

  it('skips child runs and runs beside the chat’s turns', () => {
    const runs = [
      turn('a'),
      { id: 'child', parentRunId: 'a' },
      turn('review', { workflowLane: true }),
      turn('round', { prFollowUp: true }),
      turn('b', { queuedPlanChange: true }),
    ];
    expect([...turnsRevisedByMessage(runs)]).toEqual(['a']);
  });

  it('says so in words', () => {
    expect(keptPlanningText(true)).toBe('Kept planning · you asked for changes');
    expect(keptPlanningText(false)).toBe('Kept planning');
  });
});

describe('which step the kept-planning row stands in for', () => {
  const exitPlan: StepView = {
    name: 'Approve Plan',
    status: 'failed',
    toolKind: 'switch_mode',
    toolCallId: kept.toolCallId,
  };
  const failedRead: StepView = { name: 'Read notes.txt', status: 'failed', toolKind: 'read' };
  const steps = [failedRead, exitPlan];

  it('is the declined plan step, and no other failed step', () => {
    expect([...askedStepKeys(steps, askedCalls([kept]))]).toEqual(['step-1']);
  });

  it('leaves another failed mode switch in the same turn on screen', () => {
    const unrelated: StepView = { ...exitPlan, name: 'Switch mode', toolCallId: 'other-call' };
    const unmarked: StepView = { name: 'Switch mode', status: 'failed', toolKind: 'switch_mode' };
    const turn = [unrelated, exitPlan, unmarked];
    expect([...askedStepKeys(turn, askedCalls([kept]))]).toEqual(['step-1']);
  });

  it('is none for an approved or waiting plan, or a real failure', () => {
    const approved: Approval = { ...plan, status: 'allowed', decidedBy: 'user' };
    expect(askedStepKeys(steps, askedCalls([approved])).size).toBe(0);
    expect(askedStepKeys(steps, askedCalls([plan])).size).toBe(0);
    expect(askedStepKeys(steps, askedCalls([])).size).toBe(0);
    const done: StepView = { ...exitPlan, status: 'done' };
    expect(askedStepKeys([done], askedCalls([kept])).size).toBe(0);
  });
});
