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

type Whereabouts = 'unread' | 'deferred' | 'offered' | 'missed' | 'taken';

interface SentMessage {
  id: string;
  whereabouts: Whereabouts;
}

async function sentToRun(db: Queryable, runId: string): Promise<SentMessage[]> {
  const { rows } = await db.query<SentMessage>(
    `SELECT m.id, CASE
         WHEN m.status = 'missed' THEN 'missed'
         WHEN m.status <> 'queued' THEN 'taken'
         WHEN m.handed_at IS NOT NULL THEN 'offered'
         WHEN m.delay = 'next_turn' THEN 'deferred'
         ELSE 'unread' END AS whereabouts
     FROM member_messages m JOIN runs r ON r.id = $1
     WHERE m.run_id IN (r.id, r.parent_run_id) AND m.urgency = 'now'
       AND NOT starts_with(m.body, $2)`,
    [runId, MAIN_AGENT_NOTE],
  );
  return rows;
}

export type KnownMessages = ReadonlyMap<string, Whereabouts>;

export async function messagesKnownTo(db: Queryable, runId: string): Promise<KnownMessages> {
  const sent = await sentToRun(db, runId);
  return new Map(sent.map(({ id, whereabouts }) => [id, whereabouts]));
}

function hasUnseenMessage(known: KnownMessages, current: KnownMessages): boolean {
  const arrived = [...current].some(([id, now]) => {
    const before = known.get(id);
    return now === 'unread' || before === undefined || before === 'unread';
  });
  const cameBack = [...known].some(([id, before]) => {
    const now = current.get(id);
    return before === 'offered' && now !== 'offered' && now !== 'taken';
  });
  return arrived || cameBack;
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
    const current = await messagesKnownTo(client, runId);
    if (hasUnseenMessage(known, current)) await endSignInWaits(client, runId);
  });
}
