import type { WorkflowRun } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';

export async function usageWaitsOf(
  db: Queryable,
  runIds: readonly (string | null)[],
): Promise<Map<string, string>> {
  const ids = runIds.filter((id): id is string => id !== null);
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<{ id: string; usage_wait_until: Date }>(
    `SELECT id, usage_wait_until FROM runs
     WHERE id = ANY($1::uuid[]) AND status = 'queued' AND usage_wait_until IS NOT NULL`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row.usage_wait_until.toISOString()]));
}

export function withUsageWait(run: WorkflowRun, waits: ReadonlyMap<string, string>): WorkflowRun {
  const until = run.status === 'running' && run.runId ? waits.get(run.runId) : undefined;
  return until ? { ...run, usageWaitUntil: until } : run;
}
