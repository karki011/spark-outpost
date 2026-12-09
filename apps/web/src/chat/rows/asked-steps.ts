import type { Approval } from '@spark-outpost/contracts';
import { keptPlanning } from '../plans/kept-planning.ts';
import type { StepView } from '../run-projection.ts';

const EXIT_PLAN_KIND = 'switch_mode';

export interface CardSteps {
  calls: ReadonlySet<string>;
  keptPlans: ReadonlySet<string>;
}

export function askedCalls(approvals: readonly Approval[]): CardSteps {
  return {
    calls: new Set(
      approvals
        .filter((approval) => approval.kind === 'clarify' && approval.payload.form !== undefined)
        .map((approval) => approval.toolCallId),
    ),
    keptPlans: new Set(approvals.filter(keptPlanning).map((approval) => approval.toolCallId)),
  };
}

function onCard(step: StepView, asked: CardSteps): boolean {
  if (!step.toolCallId) return false;
  if (asked.calls.has(step.toolCallId)) return true;
  if (!asked.keptPlans.has(step.toolCallId)) return false;
  return step.toolKind === EXIT_PLAN_KIND && step.status === 'failed';
}

export function askedStepKeys(
  steps: readonly StepView[],
  asked: CardSteps | undefined,
): ReadonlySet<string> {
  if (!asked || (asked.calls.size === 0 && asked.keptPlans.size === 0)) return new Set();
  return new Set(steps.flatMap((step, index) => (onCard(step, asked) ? [`step-${index}`] : [])));
}
