import {
  githubReviewStepSchema,
  type GithubReviewStep,
  type WorkflowStepOutcome,
  type WorkflowStepState,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';

interface StepRow {
  workflow_run_id: string;
  step_id: string;
  spark_name: string | null;
  state: WorkflowStepState;
  outcome: WorkflowStepOutcome | null;
  not_checked: unknown;
  refused: unknown;
  started_at: Date | null;
  finished_at: Date | null;
}

function toStep(row: StepRow): GithubReviewStep {
  return githubReviewStepSchema.parse({
    stepId: row.step_id,
    label: row.spark_name ?? row.step_id,
    state: row.state,
    outcome: row.outcome,
    notChecked: row.not_checked,
    refused: row.refused,
    startedAt: row.started_at?.toISOString() ?? null,
    finishedAt: row.finished_at?.toISOString() ?? null,
  });
}

export async function reviewStepsOf(
  db: Queryable,
  workflowRunIds: readonly string[],
): Promise<Map<string, GithubReviewStep[]>> {
  const steps = new Map<string, GithubReviewStep[]>();
  if (workflowRunIds.length === 0) return steps;
  const { rows } = await db.query<StepRow>(
    `SELECT s.workflow_run_id, s.step_id, t.name AS spark_name, s.state, s.outcome,
            s.not_checked, s.refused, s.started_at, s.finished_at
     FROM workflow_run_steps s LEFT JOIN teammates t ON t.id = s.spark_id
     WHERE s.workflow_run_id = ANY($1::uuid[]) ORDER BY s.position, s.step_id`,
    [workflowRunIds],
  );
  for (const row of rows) {
    steps.set(row.workflow_run_id, [...(steps.get(row.workflow_run_id) ?? []), toStep(row)]);
  }
  return steps;
}
