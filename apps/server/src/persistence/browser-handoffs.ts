import { SPARK_ACTION_KIND } from '@spark-outpost/contracts';
import { notifyApprovalChanged } from './approvals.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';

export async function endSignInWaits(db: Queryable, runId: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE approvals SET status = 'cancelled', decided_by = 'user', decided_at = now()
     WHERE status = 'pending' AND kind = $2
       AND payload->'sparkAction'->>'action' = 'browser_handoff'
       AND run_id IN (SELECT id FROM runs WHERE id = $1 OR parent_run_id = $1)
     RETURNING id`,
    [runId, SPARK_ACTION_KIND],
  );
  for (const { id } of rows) await notifyApprovalChanged(db, id);
}

export async function endSignInWaitIfMessaged(db: Db, runId: string, since: Date): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM conversations
       WHERE id = (SELECT conversation_id FROM runs WHERE id = $1) FOR SHARE`,
      [runId],
    );
    const { rowCount } = await client.query(
      `SELECT 1 FROM member_messages m JOIN runs r ON r.id = $1
       WHERE m.run_id IN (r.id, r.parent_run_id) AND m.urgency = 'now' AND m.created_at >= $2
       LIMIT 1`,
      [runId, since],
    );
    if (rowCount) await endSignInWaits(client, runId);
  });
}
