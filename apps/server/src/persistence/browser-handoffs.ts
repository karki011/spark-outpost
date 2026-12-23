import { SPARK_ACTION_KIND } from '@spark-outpost/contracts';
import { notifyApprovalChanged } from './approvals.ts';
import { MAIN_AGENT_NOTE } from '../workflow/message-notes.ts';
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

const UNREAD = `(m.status = 'queued' AND m.handed_at IS NULL
  AND m.delay IS DISTINCT FROM 'next_turn')`;

async function sentToRun(db: Queryable, runId: string, which = 'true'): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT m.id FROM member_messages m JOIN runs r ON r.id = $1
     WHERE m.run_id IN (r.id, r.parent_run_id) AND m.urgency = 'now'
       AND NOT starts_with(m.body, $2) AND ${which}`,
    [runId, MAIN_AGENT_NOTE],
  );
  return rows.map((row) => row.id);
}

export function readByRun(db: Queryable, runId: string): Promise<string[]> {
  return sentToRun(db, runId, `NOT ${UNREAD}`);
}

export async function endSignInWaitIfMessaged(
  db: Db,
  runId: string,
  alreadyRead: readonly string[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM conversations
       WHERE id = (SELECT conversation_id FROM runs WHERE id = $1) FOR SHARE`,
      [runId],
    );
    const sent = await sentToRun(client, runId);
    const unread = await sentToRun(client, runId, UNREAD);
    if (unread.length > 0 || sent.some((id) => !alreadyRead.includes(id))) {
      await endSignInWaits(client, runId);
    }
  });
}
