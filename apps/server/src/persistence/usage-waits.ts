import type { RunEvent } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import type { Lease } from './jobs.ts';
import { assertLeaseHeld, insertRunEvent } from './run-events.ts';

export interface UsageWait {
  waits: number;
  resume: boolean;
  prompt: string | null;
}

export interface UsageHold {
  until: Date;
  worked: boolean;
  progressed: boolean;
  prompt: string | null;
  notes: readonly RunEvent[];
}

export async function usageWaitOf(db: Queryable, runId: string): Promise<UsageWait> {
  const { rows } = await db.query<{
    usage_waits: number;
    usage_wait_resume: boolean;
    usage_wait_prompt: string | null;
  }>('SELECT usage_waits, usage_wait_resume, usage_wait_prompt FROM runs WHERE id = $1', [runId]);
  const row = rows[0];
  return {
    waits: row?.usage_waits ?? 0,
    resume: row?.usage_wait_resume ?? false,
    prompt: row?.usage_wait_prompt ?? null,
  };
}

export async function holdForUsageLimit(db: Db, lease: Lease, hold: UsageHold): Promise<void> {
  await withTransaction(db, async (client) => {
    await assertLeaseHeld(client, lease, false);
    for (const note of hold.notes) await insertRunEvent(client, lease.runId, note);
    await client.query(
      `UPDATE runs SET status = 'queued',
         usage_waits = CASE WHEN $2 THEN 1 ELSE usage_waits + 1 END,
         usage_wait_until = $3, usage_wait_resume = usage_wait_resume OR $4,
         usage_wait_prompt = COALESCE(usage_wait_prompt, $5)
       WHERE id = $1`,
      [lease.runId, hold.progressed, hold.until, hold.worked, hold.prompt],
    );
    await client.query(
      `UPDATE jobs SET status = 'queued', lease_token = NULL, lease_expires_at = NULL,
         available_at = $2, updated_at = now()
       WHERE id = $1`,
      [lease.jobId, hold.until],
    );
    await client.query(
      'UPDATE conversations SET updated_at = now() WHERE id = (SELECT conversation_id FROM runs WHERE id = $1)',
      [lease.runId],
    );
    await client.query(`SELECT pg_notify('run_events', $1)`, [lease.runId]);
  });
}

export async function requeueWorkflowStep(
  db: Queryable,
  workflowRunId: string,
  stepId: string,
): Promise<void> {
  await db.query(
    `UPDATE workflow_run_steps SET state = 'waiting', run_id = NULL, note = NULL,
       started_at = NULL, finished_at = NULL
     WHERE workflow_run_id = $1 AND step_id = $2 AND state IN ('waiting', 'running')`,
    [workflowRunId, stepId],
  );
  await db.query(
    `SELECT pg_notify('changes', json_build_object(
       'kind', 'workflow_run', 'conversationId', conversation_id, 'runId', run_id)::text)
     FROM workflow_runs WHERE id = $1`,
    [workflowRunId],
  );
}
