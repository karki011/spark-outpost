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

export async function endSignInWaitsFor(
  db: Queryable,
  messageIds: readonly string[],
): Promise<void> {
  const { rows } = await db.query<{ run_id: string }>(
    `SELECT DISTINCT run_id FROM member_messages
     WHERE id = ANY($1::uuid[]) AND urgency = 'now' AND NOT starts_with(body, $2)`,
    [messageIds, MAIN_AGENT_NOTE],
  );
  for (const { run_id } of rows) await endSignInWaits(db, run_id);
}

const OFFERED = `(m.status = 'queued' AND m.handed_at IS NOT NULL)`;
const WITH_AGENT = `(m.status NOT IN ('queued', 'missed') OR ${OFFERED})`;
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

export interface KnownMessages {
  read: readonly string[];
  offered: readonly string[];
}

export async function messagesKnownTo(db: Queryable, runId: string): Promise<KnownMessages> {
  const offered = await sentToRun(db, runId, OFFERED);
  return { offered, read: await sentToRun(db, runId, `NOT ${UNREAD}`) };
}

export async function endSignInWaitIfMessaged(
  db: Db,
  runId: string,
  known: KnownMessages,
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM conversations
       WHERE id = (SELECT conversation_id FROM runs WHERE id = $1) FOR SHARE`,
      [runId],
    );
    const sent = await sentToRun(client, runId);
    const unread = await sentToRun(client, runId, UNREAD);
    const withAgent = await sentToRun(client, runId, WITH_AGENT);
    const isNew = sent.some((id) => !known.read.includes(id) && !known.offered.includes(id));
    const cameBack = known.offered.some((id) => !withAgent.includes(id));
    if (unread.length > 0 || isNew || cameBack) {
      await endSignInWaits(client, runId);
    }
  });
}
