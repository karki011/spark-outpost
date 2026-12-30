import { chatTurn } from './chat-turns.ts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

export interface Lease {
  jobId: string;
  runId: string;
  token: string;
  attempt: number;
  queuedMs?: number;
}

function waitsForTurn(run: string, ahead: string): string {
  return `(${chatTurn(run)} AND EXISTS (
  SELECT 1 FROM runs ${ahead}
  WHERE ${ahead}.conversation_id = ${run}.conversation_id AND ${ahead}.id <> ${run}.id
    AND ${chatTurn(ahead)}
    AND (${ahead}.status IN ('running', 'awaiting_approval')
      OR (${ahead}.status = 'queued'
        AND (${ahead}.created_at, ${ahead}.id) < (${run}.created_at, ${run}.id)))))`;
}

export const PLUGIN_REVIEW_MAX_WAIT_SECONDS = 60;

const REPLY_STARTED = `('TEXT_MESSAGE_START', 'REASONING_START', 'TOOL_CALL_START')`;

const CHAT_TURN_STARTING = `EXISTS (
  SELECT 1 FROM runs turn JOIN jobs turn_job ON turn_job.run_id = turn.id
  WHERE ${chatTurn('turn')} AND turn.role IS DISTINCT FROM 'digest'
    AND ((turn_job.status = 'queued' AND turn_job.available_at <= now()
        AND NOT ${waitsForTurn('turn', 'turn_ahead')})
      OR (turn_job.status = 'leased' AND turn_job.lease_expires_at > now()
        AND turn.status IN ('queued', 'running')
        AND NOT EXISTS (
          SELECT 1 FROM run_events reply
          WHERE reply.run_id = turn.id AND reply.type IN ${REPLY_STARTED}))))`;

const WAITS_FOR_STARTING_TURN = `(EXISTS (SELECT 1 FROM user_plugin_reviews v WHERE v.run_id = r.id)
  AND j.created_at > now() - make_interval(secs => ${PLUGIN_REVIEW_MAX_WAIT_SECONDS})
  AND ${CHAT_TURN_STARTING})`;

export async function claimNextJob(db: Queryable, leaseSeconds: number): Promise<Lease | null> {
  const { rows } = await db.query<{
    id: string;
    run_id: string;
    lease_token: string;
    attempts: number;
    queued_ms: number;
  }>(
    `UPDATE jobs SET
       status = 'leased',
       attempts = attempts + 1,
       lease_token = $1,
       lease_expires_at = now() + make_interval(secs => $2),
       updated_at = now()
     WHERE id = (
       SELECT j.id FROM jobs j JOIN runs r ON r.id = j.run_id
       WHERE j.status = 'queued' AND j.available_at <= now() AND NOT ${waitsForTurn('r', 'ahead')}
         AND NOT ${WAITS_FOR_STARTING_TURN}
       ORDER BY j.available_at, j.created_at
       FOR UPDATE OF j SKIP LOCKED
       LIMIT 1
     )
     RETURNING id, run_id, lease_token, attempts,
       (EXTRACT(EPOCH FROM now() - GREATEST(created_at, available_at)) * 1000)::float8 AS queued_ms`,
    [newId(), leaseSeconds],
  );
  const row = rows[0];
  return row
    ? {
        jobId: row.id,
        runId: row.run_id,
        token: row.lease_token,
        attempt: row.attempts,
        queuedMs: Math.max(0, row.queued_ms),
      }
    : null;
}

export async function renewLease(
  db: Queryable,
  lease: Lease,
  leaseSeconds: number,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE jobs SET lease_expires_at = now() + make_interval(secs => $3), updated_at = now()
     WHERE id = $1 AND lease_token = $2 AND status = 'leased' AND lease_expires_at > now()`,
    [lease.jobId, lease.token, leaseSeconds],
  );
  return rowCount === 1;
}

export async function findExpiredLeases(db: Queryable): Promise<Lease[]> {
  const { rows } = await db.query<{
    id: string;
    run_id: string;
    lease_token: string;
    attempts: number;
  }>(
    `SELECT id, run_id, lease_token, attempts FROM jobs
     WHERE status = 'leased' AND lease_expires_at <= now()
     ORDER BY lease_expires_at`,
  );
  return rows.map((row) => ({
    jobId: row.id,
    runId: row.run_id,
    token: row.lease_token,
    attempt: row.attempts,
  }));
}
