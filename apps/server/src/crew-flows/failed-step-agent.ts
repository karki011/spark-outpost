import { failedStepAgentSchema, type FailedStepAgent } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';

export async function recordFailedStepAgent(
  db: Queryable,
  workflowRunId: string,
  stepId: string,
  agent: FailedStepAgent,
): Promise<void> {
  await db.query(
    `UPDATE workflow_run_steps SET failed_agent = $3::jsonb
     WHERE workflow_run_id = $1 AND step_id = $2`,
    [workflowRunId, stepId, JSON.stringify(agent)],
  );
}

export function storedFailedStepAgent(raw: unknown): FailedStepAgent | null {
  return failedStepAgentSchema.safeParse(raw).data ?? null;
}
