import type { CheckFinding, CheckReviewer, ReportCheck } from '@spark-outpost/contracts';

export const CHECK_INTERRUPTED = 'The check did not finish';
export const FIX_DID_NOT_FINISH = 'The fix turn did not finish';

export type CheckState = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface CheckRound {
  state: CheckState;
  reviewer: CheckReviewer | null;
  findings: readonly CheckFinding[];
  reason: string | null;
  fixRunId: string | null;
}

export interface StepFacts {
  turnRunId: string | null;
  turnSucceeded: boolean;
  check: CheckRound | null;
  confirm: CheckRound | null;
}

export type CheckStep =
  | { action: 'plan' }
  | { action: 'wait' }
  | { action: 'fix'; findings: readonly CheckFinding[] }
  | { action: 'confirm' }
  | { action: 'report'; check: ReportCheck };

function isBlocking(finding: CheckFinding): boolean {
  return finding.severity === 'critical' || finding.severity === 'high';
}

export function blocking(findings: readonly CheckFinding[]): CheckFinding[] {
  return findings.filter(isBlocking);
}

function others(findings: readonly CheckFinding[]): CheckFinding[] {
  return findings.filter((finding) => !isBlocking(finding));
}

function settled(round: CheckRound): boolean {
  return round.state !== 'pending' && round.state !== 'running';
}

function notChecked(round: CheckRound): ReportCheck {
  return {
    verdict: 'not_checked',
    reviewer: round.reviewer,
    found: 0,
    open: [],
    others: [],
    reason: round.reason ?? CHECK_INTERRUPTED,
  };
}

function openAfter(
  check: CheckRound,
  open: readonly CheckFinding[],
  reason: string | null,
): ReportCheck {
  const found = blocking(check.findings).length;
  const verdict = open.length === 0 ? 'fixed' : 'open';
  return {
    verdict,
    reviewer: check.reviewer,
    found,
    open: [...open],
    others: others(check.findings),
    reason,
  };
}

function afterFix(facts: StepFacts, check: CheckRound): CheckStep {
  const original = blocking(check.findings);
  if (!facts.turnSucceeded) {
    return { action: 'report', check: openAfter(check, original, FIX_DID_NOT_FINISH) };
  }
  const { confirm } = facts;
  if (confirm === null) return { action: 'confirm' };
  if (!settled(confirm)) return { action: 'wait' };
  if (confirm.state !== 'done') {
    return {
      action: 'report',
      check: openAfter(check, original, confirm.reason ?? CHECK_INTERRUPTED),
    };
  }
  return { action: 'report', check: openAfter(check, blocking(confirm.findings), null) };
}

export function checkStep(facts: StepFacts): CheckStep {
  const { check } = facts;
  if (check === null) return { action: 'plan' };
  if (!settled(check)) return { action: 'wait' };
  if (check.state !== 'done') return { action: 'report', check: notChecked(check) };
  if (check.fixRunId !== null && check.fixRunId === facts.turnRunId) return afterFix(facts, check);
  if (check.fixRunId !== null) return { action: 'wait' };
  const found = blocking(check.findings);
  if (found.length === 0) {
    return {
      action: 'report',
      check: {
        verdict: 'passed',
        reviewer: check.reviewer,
        found: 0,
        open: [],
        others: others(check.findings),
        reason: null,
      },
    };
  }
  return { action: 'fix', findings: found };
}
