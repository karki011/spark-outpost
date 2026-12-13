import type { TeammateView, WorkflowSummary } from '@spark-outpost/contracts';
import type { SparkCheck } from '../sparks-page/spark-checks-model.ts';

type CheckWorkflow = Pick<WorkflowSummary, 'id' | 'stages'>;
type CheckSpark = Pick<TeammateView, 'id' | 'name' | 'face'>;

export interface HomeCheck<T extends CheckSpark> {
  spark: T;
  check: SparkCheck;
}

function onlySparkOf(workflow: CheckWorkflow): string | null {
  const steps = workflow.stages.flat();
  return steps.length === 1 ? (steps[0]!.sparkId ?? null) : null;
}

export function homeChecks<T extends CheckSpark>(
  checks: readonly SparkCheck[],
  workflows: readonly CheckWorkflow[],
  sparks: readonly T[],
): HomeCheck<T>[] {
  const sparkOf = new Map(workflows.map((workflow) => [workflow.id, onlySparkOf(workflow)]));
  return checks.flatMap((check) => {
    const spark = sparks.find((entry) => entry.id === sparkOf.get(check.workflowId));
    return spark ? [{ spark, check }] : [];
  });
}
