import { describe, expect, it } from 'vitest';
import type { CheckFinding } from '@spark-outpost/contracts';
import {
  CHECK_INTERRUPTED,
  checkStep,
  FIX_DID_NOT_FINISH,
  type CheckRound,
  type StepFacts,
} from './step.ts';

const reviewer = { provider: 'codex', model: 'gpt', label: 'GPT' };
const high: CheckFinding = { severity: 'high', path: 'a.ts', line: 3, text: 'Breaks login.' };
const low: CheckFinding = { severity: 'low', path: null, line: null, text: 'Naming.' };

function round(change: Partial<CheckRound> = {}): CheckRound {
  return { state: 'done', reviewer, findings: [], reason: null, fixRunId: null, ...change };
}

function facts(change: Partial<StepFacts> = {}): StepFacts {
  return { turnSucceeded: true, check: null, confirm: null, ...change };
}

describe('checkStep', () => {
  it('plans a check when none was started', () => {
    expect(checkStep(facts())).toEqual({ action: 'plan' });
  });

  it.each(['pending', 'running'] as const)('waits while the check is %s', (state) => {
    expect(checkStep(facts({ check: round({ state }) }))).toEqual({ action: 'wait' });
  });

  it('reports passed when nothing blocking was found', () => {
    expect(checkStep(facts({ check: round({ findings: [low] }) }))).toEqual({
      action: 'report',
      check: { verdict: 'passed', reviewer, found: 0, open: [], others: [low], reason: null },
    });
  });

  it.each([
    ['skipped', 'Skipped by you', 'Skipped by you'],
    ['failed', null, CHECK_INTERRUPTED],
  ] as const)('reports not checked when the check was %s', (state, reason, said) => {
    expect(checkStep(facts({ check: round({ state, reason }) }))).toEqual({
      action: 'report',
      check: { verdict: 'not_checked', reviewer, found: 0, open: [], others: [], reason: said },
    });
  });

  it('asks for one fix of the blocking findings only', () => {
    expect(checkStep(facts({ check: round({ findings: [high, low] }) }))).toEqual({
      action: 'fix',
      findings: [high],
    });
  });

  it('reports the blocking findings open when the fix round cannot be sent or was stopped', () => {
    const check = round({ findings: [high, low] });
    expect(checkStep(facts({ check, fixBlocked: 'Archived' }))).toEqual({
      action: 'report',
      check: {
        verdict: 'open',
        reviewer,
        found: 1,
        open: [high],
        others: [low],
        reason: 'Archived',
      },
    });
    const stopped = round({ findings: [high], reason: 'Stopped' });
    expect(checkStep(facts({ check: stopped }))).toMatchObject({
      action: 'report',
      check: { verdict: 'open', reason: 'Stopped' },
    });
  });

  it('treats a later turn of the task, such as a nudge, as the end of the fix round', () => {
    const check = round({ findings: [high], fixRunId: 'fix' });
    expect(checkStep(facts({ check }))).toEqual({ action: 'confirm' });
  });

  it('confirms after the fix turn succeeds, then waits for the confirmation', () => {
    const check = round({ findings: [high], fixRunId: 'fix' });
    expect(checkStep(facts({ check }))).toEqual({ action: 'confirm' });
    const confirm = round({ state: 'running' });
    expect(checkStep(facts({ check, confirm }))).toEqual({ action: 'wait' });
  });

  it('reports fixed when the confirmation finds none of them, open when some stay', () => {
    const check = round({ findings: [high, low], fixRunId: 'fix' });
    const fixed = checkStep(facts({ check, confirm: round({ findings: [low] }) }));
    expect(fixed).toEqual({
      action: 'report',
      check: { verdict: 'fixed', reviewer, found: 1, open: [], others: [low], reason: null },
    });
    const open = checkStep(facts({ check, confirm: round({ findings: [high] }) }));
    expect(open).toEqual({
      action: 'report',
      check: { verdict: 'open', reviewer, found: 1, open: [high], others: [low], reason: null },
    });
  });

  it('reports the findings open without confirming when the fix turn fails', () => {
    const check = round({ findings: [high], fixRunId: 'fix' });
    expect(checkStep(facts({ turnSucceeded: false, check }))).toEqual({
      action: 'report',
      check: {
        verdict: 'open',
        reviewer,
        found: 1,
        open: [high],
        others: [],
        reason: FIX_DID_NOT_FINISH,
      },
    });
  });

  it('reports the findings open when the confirmation does not finish', () => {
    const check = round({ findings: [high], fixRunId: 'fix' });
    const confirm = round({ state: 'failed', reason: null });
    expect(checkStep(facts({ check, confirm }))).toEqual({
      action: 'report',
      check: {
        verdict: 'open',
        reviewer,
        found: 1,
        open: [high],
        others: [],
        reason: CHECK_INTERRUPTED,
      },
    });
  });
});
