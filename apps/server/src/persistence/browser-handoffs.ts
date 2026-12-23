import { SPARK_ACTION_KIND } from '@spark-outpost/contracts';
import { notifyApprovalChanged } from './approvals.ts';
import { MAIN_AGENT_NOTE, RELAY_NOTE } from '../workflow/message-notes.ts';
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

const TYPED_BY_USER = `m.urgency = 'now' AND NOT starts_with(m.body, $2)
  AND NOT starts_with(m.body, $3)`;

export async function sentToRun(db: Queryable, runId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT m.id FROM member_messages m JOIN runs r ON r.id = $1
     WHERE m.run_id IN (r.id, r.parent_run_id) AND ${TYPED_BY_USER}`,
    [runId, MAIN_AGENT_NOTE, RELAY_NOTE],
  );
  return rows.map((row) => row.id);
}

export async function endSignInWaitIfMessaged(
  db: Db,
  runId: string,
  sentBefore: readonly string[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM conversations
       WHERE id = (SELECT conversation_id FROM runs WHERE id = $1) FOR SHARE`,
      [runId],
    );
    const sent = await sentToRun(client, runId);
    if (sent.some((id) => !sentBefore.includes(id))) await endSignInWaits(client, runId);
  });
}
