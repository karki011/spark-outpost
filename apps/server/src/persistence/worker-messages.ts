import type { Queryable } from './db.ts';
import { runSubagents } from './subagents.ts';

export interface WorkerMessage {
  id: string;
  childId: string;
  text: string;
}

export async function queueWorkerMessage(db: Queryable, runId: string, message: WorkerMessage) {
  const { id, childId, text } = message;
  await db.query(
    "DELETE FROM worker_messages WHERE run_id=$1 AND created_at < now() - interval '2 minutes'",
    [runId],
  );
  const result = await db.query(
    `WITH inserted AS (
       INSERT INTO worker_messages(id, run_id, child_id, body)
       SELECT $1, id, $3, $4 FROM runs
       WHERE id=$2 AND status IN ('running','awaiting_approval') AND cancel_requested_at IS NULL
       ON CONFLICT DO NOTHING RETURNING run_id
     ) SELECT pg_notify('run_signals', run_id::text) FROM inserted`,
    [id, runId, childId, text],
  );
  return result.rowCount === 1;
}

export async function claimWorkerMessage(db: Queryable, runId: string, id: string) {
  const { rows } = await db.query<WorkerMessage>(
    `WITH pending AS (
       SELECT id, child_id, body FROM worker_messages WHERE run_id=$1 AND id=$2
         AND EXISTS (SELECT 1 FROM runs WHERE id=$1 AND status IN ('running','awaiting_approval') AND cancel_requested_at IS NULL)
         AND claimed_at IS NULL AND created_at > now() - interval '10 seconds' FOR UPDATE
     ) UPDATE worker_messages m SET claimed_at=now(), body=NULL FROM pending p
       WHERE m.id=p.id RETURNING m.id, p.child_id AS "childId", p.body AS text`,
    [runId, id],
  );
  const message = rows[0];
  if (!message) return null;
  const agents = await runSubagents(db, runId);
  if (agents.some((a) => a.id === message.childId && a.state === 'working')) return message;
  await finishWorkerMessage(db, id, false);
  return null;
}

export async function finishWorkerMessage(db: Queryable, id: string, accepted: boolean) {
  await db.query('UPDATE worker_messages SET accepted=$2 WHERE id=$1', [id, accepted]);
}

export async function workerReceipt(db: Queryable, id: string) {
  const { rows } = await db.query<{ accepted: boolean | null; active: boolean; claimed: boolean }>(
    `SELECT m.accepted, r.status IN ('running','awaiting_approval') AND r.cancel_requested_at IS NULL AS active,
       m.claimed_at IS NOT NULL AS claimed FROM worker_messages m JOIN runs r ON r.id=m.run_id WHERE m.id=$1`,
    [id],
  );
  return rows[0];
}
