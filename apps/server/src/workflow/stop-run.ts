import { expirePendingApprovals } from '../persistence/approvals.ts';
import { isTerminalRunStatus, type Run } from '@spark-outpost/contracts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { missUnsentOnStop } from '../persistence/member-messages.ts';
import { insertRunEvent } from '../persistence/run-events.ts';
import { getRun, lockTopRun, requestCancel } from '../persistence/runs.ts';
import { runEvents } from './run-events.ts';
import { stopTurnTerminals } from './stop-terminals.ts';

export type StopOutcome = 'stopping' | 'stopped' | 'already_finished';

export interface StopResult {
  run: Run;
  outcome: StopOutcome;
}

export async function stopRun(db: Db, runId: string): Promise<StopResult | null> {
  const before = await getRun(db, runId);
  if (!before) return null;
  if (isTerminalRunStatus(before.status)) return { run: before, outcome: 'already_finished' };
  await withTransaction(db, async (client) => {
    await lockTopRun(client, runId);
    await requestCancel(client, runId);
    if (before.pilot) await expirePendingApprovals(client, runId, 'stop', 'cancelled');
    await missUnsentOnStop(client, runId);
  });
  await stopTurnTerminals(db, runId);
  await withTransaction(db, (client) => cancelUnclaimed(client, runId));
  const run = (await getRun(db, runId)) ?? before;
  return { run, outcome: isTerminalRunStatus(run.status) ? 'stopped' : 'stopping' };
}

export async function stopUsageWait(client: DbClient, runId: string): Promise<boolean> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM runs WHERE id = $1 AND status = 'queued' AND usage_wait_until IS NOT NULL`,
    [runId],
  );
  if (rowCount !== 1 || !(await cancelUnclaimed(client, runId))) return false;
  await missUnsentOnStop(client, runId);
  return true;
}

async function cancelUnclaimed(client: DbClient, runId: string): Promise<boolean> {
  const job = await client.query(
    `UPDATE jobs SET status = 'done', lease_token = NULL, lease_expires_at = NULL,
       updated_at = now()
     WHERE run_id = $1 AND status = 'queued'
       AND EXISTS (SELECT 1 FROM runs WHERE id = $1 AND status = 'queued')
     RETURNING id`,
    [runId],
  );
  if (job.rowCount !== 1) {
    const native = await client.query(
      `UPDATE runs r SET status = 'cancelled', finished_at = now()
       FROM conversations c WHERE r.id = $1 AND c.id = r.conversation_id
         AND c.session_type = 'terminal' AND r.status = 'queued'
         AND NOT EXISTS (SELECT 1 FROM jobs WHERE run_id = r.id) RETURNING r.id`,
      [runId],
    );
    if (native.rowCount !== 1) return false;
  }
  const { rows } = await client.query<{ conversation_id: string; parent_run_id: string | null }>(
    `UPDATE runs SET status = 'cancelled', finished_at = now()
     WHERE id = $1 RETURNING conversation_id, parent_run_id`,
    [runId],
  );
  const threadId = rows[0]!.conversation_id;
  const parentRunId = rows[0]!.parent_run_id;
  const started = await client.query('SELECT 1 FROM run_events WHERE run_id = $1 LIMIT 1', [runId]);
  if (started.rowCount === 0) {
    await insertRunEvent(
      client,
      runId,
      runEvents.started({ runId, threadId, ...(parentRunId ? { parentRunId } : {}) }),
    );
  }
  await insertRunEvent(client, runId, runEvents.cancelled({ runId, threadId }));
  await client.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [threadId]);
  await client.query(`SELECT pg_notify('run_events', $1)`, [runId]);
  return true;
}
