import type { Approval } from '@spark-outpost/contracts';
import type { StepView } from '../run-projection.ts';

export function askedCalls(approvals: readonly Approval[]): ReadonlySet<string> {
  return new Set(
    approvals
      .filter((approval) => approval.kind === 'clarify' && approval.payload.form !== undefined)
      .map((approval) => approval.toolCallId),
  );
}

export function askedStepKeys(
  steps: readonly StepView[],
  asked: ReadonlySet<string> | undefined,
): ReadonlySet<string> {
  if (!asked || asked.size === 0) return new Set();
  return new Set(
    steps.flatMap((step, index) =>
      step.toolCallId && asked.has(step.toolCallId) ? [`step-${index}`] : [],
    ),
  );
}
