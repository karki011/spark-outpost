import type { Approval } from '@spark-outpost/contracts';
import { keptPlanning } from '../plans/kept-planning.ts';
import type { StepView } from '../run-projection.ts';

const EXIT_PLAN_KIND = 'switch_mode';

export interface CardSteps {
  calls: ReadonlySet<string>;
  keptPlanning: boolean;
}

export function askedCalls(approvals: readonly Approval[]): CardSteps {
  return {
    calls: new Set(
      approvals
        .filter((approval) => approval.kind === 'clarify' && approval.payload.form !== undefined)
        .map((approval) => approval.toolCallId),
    ),
    keptPlanning: approvals.some(keptPlanning),
  };
}

function onCard(step: StepView, asked: CardSteps): boolean {
  if (step.toolCallId && asked.calls.has(step.toolCallId)) return true;
  return asked.keptPlanning && step.toolKind === EXIT_PLAN_KIND && step.status === 'failed';
}

export function askedStepKeys(
  steps: readonly StepView[],
  asked: CardSteps | undefined,
): ReadonlySet<string> {
  if (!asked || (asked.calls.size === 0 && !asked.keptPlanning)) return new Set();
  return new Set(steps.flatMap((step, index) => (onCard(step, asked) ? [`step-${index}`] : [])));
}
