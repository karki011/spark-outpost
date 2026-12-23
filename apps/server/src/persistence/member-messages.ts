import type {
  MemberMessage,
  MemberMessageDelay,
  MemberMessageStatus,
  MemberMessageUrgency,
} from '@spark-outpost/contracts';
import { endSignInWaitsFor } from './browser-handoffs.ts';
import type { ShotAnchor } from './browser-screenshots.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { notFollowUp } from './chat-turns.ts';
import type { Lease } from './jobs.ts';
import { holdsLease } from './run-events.ts';
import { RUN_SIGNAL_CHANNEL } from './run-signals.ts';

interface MemberMessageRow {
  id: string;
  run_id: string;
  body: string;
  attachment_ids?: string[];
  annotations?: MemberMessage['annotations'];
  urgency: MemberMessageUrgency;
  status: MemberMessageStatus;
  message_id: string | null;
  created_at: Date;
  delivered_at: Date | null;
  delivered_run_id: string | null;
  delivered_text_offset: number | null;
  delivered_text_before: string | null;
  delivered_text_held: number | null;
  handed_at?: Date | null;
  delay?: MemberMessageDelay | null;
}

export interface NewMemberMessage {
  id: string;
  conversationId: string;
  runId: string;
  body: string;
  urgency: MemberMessageUrgency;
  attachmentIds?: readonly string[] | undefined;
  annotations?: MemberMessage['annotations'];
  status?: MemberMessageStatus;
  messageId?: string | null;
}

function toMemberMessage(row: MemberMessageRow): MemberMessage {
  return {
    id: row.id,
    runId: row.run_id,
    body: row.body,
    ...(row.attachment_ids?.length ? { attachmentIds: row.attachment_ids } : {}),
    ...(row.annotations?.length ? { annotations: row.annotations } : {}),
    urgency: row.urgency,
    status: row.status,
    messageId: row.message_id,
    createdAt: row.created_at.toISOString(),
    deliveredAt: row.delivered_at ? row.delivered_at.toISOString() : null,
    deliveredRunId: row.delivered_run_id,
    textOffset: row.delivered_text_offset,
    textBefore: row.delivered_text_before,
    textHeld: row.delivered_text_held,
    ...(row.handed_at ? { handedAt: row.handed_at.toISOString() } : {}),
    ...(row.delay ? { delay: row.delay } : {}),
  };
}

function inOrder(rows: readonly MemberMessageRow[]): MemberMessage[] {
  return [...rows]
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))
    .map(toMemberMessage);
}

export async function insertMemberMessage(
  db: Queryable,
  message: NewMemberMessage,
): Promise<MemberMessage> {
  await db.query(
    `WITH inserted AS (
       INSERT INTO member_messages (id, conversation_id, run_id, body, urgency, status, message_id, attachment_ids, annotations)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING RETURNING run_id
     ) SELECT pg_notify('${RUN_SIGNAL_CHANNEL}', run_id::text) FROM inserted`,
    [
      message.id,
      message.conversationId,
      message.runId,
      message.body,
      message.urgency,
      message.status ?? 'queued',
      message.messageId ?? null,
      [...(message.attachmentIds ?? [])],
      JSON.stringify(message.annotations ?? []),
    ],
  );
  const stored = await getMemberMessage(db, message.id);
  if (!stored) throw new Error(`Member message ${message.id} was not saved.`);
  return stored;
}

export async function getMemberMessage(db: Queryable, id: string): Promise<MemberMessage | null> {
  const { rows } = await db.query<MemberMessageRow>('SELECT * FROM member_messages WHERE id = $1', [
    id,
  ]);
  return rows[0] ? toMemberMessage(rows[0]) : null;
}

export async function listMemberMessages(
  db: Queryable,
  conversationId: string,
): Promise<MemberMessage[]> {
  const { rows } = await db.query<MemberMessageRow>(
    `SELECT m.* FROM member_messages m
     WHERE m.conversation_id = $1 AND NOT EXISTS (SELECT 1 FROM chat_asks a WHERE a.id = m.id)
     ORDER BY m.created_at, m.id`,
    [conversationId],
  );
  return rows.map(toMemberMessage);
}

const HELD_ONLY = `CASE WHEN delay = 'held' THEN delay END`;

export async function claimMemberMessages(
  db: Db,
  runId: string,
  topRunId: string,
  urgentOnly: boolean,
  lease?: Lease,
): Promise<MemberMessage[]> {
  return withTransaction(db, async (client) => {
    if (lease && !(await holdsLease(client, lease))) return [];
    await client.query('SELECT 1 FROM runs WHERE id = $1 FOR SHARE', [topRunId]);
    const { rows } = await client.query<MemberMessageRow>(
      `UPDATE member_messages SET handed_at = now(), handed_run_id = $1, delay = ${HELD_ONLY}
       WHERE status = 'queued' AND handed_at IS NULL
         AND (run_id = $1
           OR (urgency = 'now' AND run_id = $2 AND delay IS DISTINCT FROM 'next_turn'))
         AND ($3::boolean IS FALSE OR urgency = 'now')
         AND NOT EXISTS (
           SELECT 1 FROM runs r
           WHERE r.id = $2 AND r.cancel_requested_at IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM member_messages i
             WHERE i.run_id IN ($1, $2) AND i.status = 'interrupting'))
       RETURNING *`,
      [runId, topRunId, urgentOnly],
    );
    return inOrder(rows);
  });
}

export async function deliverMemberMessages(
  db: Queryable,
  ids: readonly string[],
  runId: string,
  anchor: ShotAnchor | null = null,
  delay: Extract<MemberMessageDelay, 'held'> | null = null,
  acceptedAt: Date | null = null,
): Promise<MemberMessage[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<MemberMessageRow>(
    `UPDATE member_messages SET status = 'delivered',
       delivered_at = COALESCE($7::timestamptz, now()), delivered_run_id = $2,
       delivered_text_offset = $3, delivered_text_before = $4, delivered_text_held = $5, delay = $6
     WHERE id = ANY($1::uuid[]) AND status = 'queued' AND handed_at IS NOT NULL
       AND (handed_run_id IS NULL OR handed_run_id = $2)
     RETURNING *`,
    [
      ids,
      runId,
      anchor?.textOffset ?? null,
      anchor?.textBefore ?? null,
      anchor?.textHeld ?? null,
      delay,
      acceptedAt,
    ],
  );
  return inOrder(rows);
}

export async function noteMessageDelay(
  db: Queryable,
  ids: readonly string[],
  delay: Extract<MemberMessageDelay, 'held' | 'unanswered'>,
): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE member_messages SET delay = $2
     WHERE id = ANY($1::uuid[]) AND status = 'queued'
       AND ($2 <> 'unanswered' OR handed_at IS NOT NULL)`,
    [ids, delay],
  );
}

export interface LateMessages {
  nextTurn: string[];
  missed: string[];
}

export async function deferToNextTurn(db: Queryable, runId: string): Promise<LateMessages> {
  const { rows } = await db.query<{ id: string; status: MemberMessageStatus }>(
    `WITH stop AS (
       SELECT r.cancel_requested_at IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM member_messages i
         WHERE i.run_id = $1 AND i.status = 'interrupting') AS by_user
       FROM runs r WHERE r.id = $1)
     UPDATE member_messages m
     SET status = CASE WHEN s.by_user THEN 'missed' ELSE m.status END,
       delay = CASE WHEN s.by_user THEN NULL ELSE 'next_turn' END
     FROM stop s
     WHERE m.run_id = $1 AND m.status = 'queued' AND m.urgency = 'now' AND m.handed_at IS NULL
       AND m.message_id IS NULL AND (s.by_user OR m.delay IS DISTINCT FROM 'next_turn')
     RETURNING m.id, m.status`,
    [runId],
  );
  const withStatus = (status: MemberMessageStatus) =>
    rows.filter((row) => row.status === status).map((row) => row.id);
  return { nextTurn: withStatus('queued'), missed: withStatus('missed') };
}

export async function setMemberMessageStatus(
  db: Db,
  ids: readonly string[],
  status: Extract<MemberMessageStatus, 'queued' | 'interrupting' | 'missed'>,
): Promise<void> {
  if (ids.length === 0) return;
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT 1 FROM conversations
     WHERE id IN (SELECT conversation_id FROM member_messages WHERE id = ANY($1::uuid[]))
     ORDER BY id FOR NO KEY UPDATE`,
      [ids],
    );
    const { rows } = await client.query<{ id: string }>(
      `UPDATE member_messages SET status = $2, handed_at = NULL, handed_run_id = NULL,
       delay = CASE WHEN $2 = 'queued' THEN ${HELD_ONLY} END,
       delivered_at = CASE WHEN $2 IN ('queued', 'missed') THEN NULL ELSE delivered_at END,
       delivered_run_id = CASE WHEN $2 = 'queued' THEN NULL ELSE delivered_run_id END,
       delivered_text_offset = CASE WHEN $2 IN ('queued', 'missed') THEN NULL ELSE delivered_text_offset END,
       delivered_text_before = CASE WHEN $2 IN ('queued', 'missed') THEN NULL ELSE delivered_text_before END,
       delivered_text_held = CASE WHEN $2 IN ('queued', 'missed') THEN NULL ELSE delivered_text_held END
     WHERE id = ANY($1::uuid[]) AND status IN ('queued', 'interrupting')
     RETURNING id`,
      [ids, status],
    );
    if (status !== 'interrupting')
      await endSignInWaitsFor(
        client,
        rows.map((row) => row.id),
      );
  });
}

export async function interruptForMessages(
  db: Queryable,
  ids: readonly string[],
  topRunId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `WITH running AS (
       SELECT id FROM runs
       WHERE id = $2 AND cancel_requested_at IS NULL AND finished_at IS NULL
       FOR UPDATE)
     UPDATE member_messages
     SET status = 'interrupting', handed_at = NULL, handed_run_id = NULL, delay = NULL
     WHERE id = ANY($1::uuid[]) AND status IN ('queued', 'interrupting')
       AND EXISTS (SELECT 1 FROM running)`,
    [ids, topRunId],
  );
  return (rowCount ?? 0) > 0;
}

export async function missUnsentOnStop(db: Queryable, runId: string): Promise<void> {
  await db.query(
    `WITH RECURSIVE tree AS (
       SELECT id FROM runs WHERE id = $1
       UNION ALL
       SELECT child.id FROM runs child JOIN tree ON child.parent_run_id = tree.id
     )
     UPDATE member_messages
     SET status = 'missed', handed_at = NULL, handed_run_id = NULL, delay = NULL
     WHERE message_id IS NULL AND run_id IN (SELECT id FROM tree)
       AND (status = 'interrupting' OR (status = 'queued' AND handed_at IS NULL))`,
    [runId],
  );
}

export async function removeMemberMessages(db: Queryable, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query('DELETE FROM member_messages WHERE id = ANY($1::uuid[])', [ids]);
}

const TAKEN_IN_EVENTS = [
  'STEP_STARTED',
  'REASONING_START',
  'TEXT_MESSAGE_CONTENT',
  'TOOL_CALL_START',
];

const DELIVERED_UNREAD = `m.status = 'delivered' AND NOT EXISTS (
  SELECT 1 FROM run_events e JOIN runs r ON r.id = e.run_id
  WHERE e.run_id = m.delivered_run_id AND e.created_at > m.delivered_at
    AND e.created_at < COALESCE(r.cancel_requested_at, 'infinity')
    AND e.type = ANY($2::text[]))`;

export async function markUnreadAfterCrash(db: Queryable, runId: string): Promise<void> {
  await db.query(
    `UPDATE member_messages m SET status = 'missed', delay = 'unanswered'
     WHERE m.message_id IS NULL AND (
       (${DELIVERED_UNREAD}
         AND m.delivered_run_id IN (SELECT id FROM runs WHERE id = $1 OR parent_run_id = $1))
       OR (m.status = 'queued' AND m.handed_at IS NOT NULL
         AND COALESCE(m.handed_run_id, m.run_id) IN (
           SELECT id FROM runs WHERE id = $1 OR parent_run_id = $1)))`,
    [runId, TAKEN_IN_EVENTS],
  );
}

export interface AcceptedMessage {
  id: string;
  at: Date;
  overdue?: boolean;
  anchor?: ShotAnchor | null;
}

export interface RunEnd {
  stopped: boolean;
  topRunId?: string;
  unknown?: readonly string[];
  handed?: readonly string[];
  accepted?: readonly AcceptedMessage[];
  lease?: Lease;
}

export async function settleRunMessages(db: Db, runId: string, end: RunEnd): Promise<void> {
  await withTransaction(db, async (client) => {
    const holds = !end.lease || (await holdsLease(client, end.lease));
    await client.query('SELECT 1 FROM runs WHERE id = $1 FOR UPDATE', [end.topRunId ?? runId]);
    for (const { id, at, overdue, anchor } of end.accepted ?? []) {
      await deliverMemberMessages(client, [id], runId, anchor, overdue ? 'held' : null, at);
    }
    if (!holds) return;
    await settleUnreceived(client, runId, end);
    await unsteerMissedAsks(client, end.unknown ?? []);
  });
}

async function unsteerMissedAsks(db: Queryable, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE chat_asks a SET delivered_as = NULL, run_id = NULL
     FROM member_messages m
     WHERE a.id = m.id AND m.id = ANY($1::uuid[]) AND m.status = 'missed'
       AND a.settled_at IS NULL`,
    [ids],
  );
}

const HELD_ELSEWHERE = `(m.status = 'queued' AND m.handed_at IS NOT NULL
  AND m.handed_run_id IS DISTINCT FROM $1 AND m.handed_run_id IS NOT NULL
  AND NOT m.id = ANY($5::uuid[]))`;

async function settleUnreceived(db: Queryable, runId: string, end: RunEnd): Promise<void> {
  await db.query(
    `WITH facts AS (
       SELECT ($3::boolean OR r.cancel_requested_at IS NOT NULL) AND NOT EXISTS (
         SELECT 1 FROM member_messages i
         WHERE i.run_id IN ($1, $6) AND i.status = 'interrupting') AS by_user
       FROM runs r WHERE r.id = $1),
     ended AS (
       SELECT m.id, ${HELD_ELSEWHERE} AS elsewhere,
         CASE WHEN m.status = 'delivered' OR f.by_user OR m.urgency = 'next'
             OR m.id = ANY($4::uuid[]) OR ${HELD_ELSEWHERE}
           THEN 'missed' ELSE 'queued' END AS final
       FROM member_messages m CROSS JOIN facts f
       WHERE m.message_id IS NULL AND (
         (m.status = 'queued' AND (m.run_id = $1 OR m.id = ANY($5::uuid[])))
         OR (($3::boolean OR m.id = ANY($4::uuid[])) AND m.delivered_run_id = $1
           AND ${DELIVERED_UNREAD}))
       FOR UPDATE OF m)
     UPDATE member_messages m SET status = e.final, handed_at = NULL, handed_run_id = NULL,
       delay = CASE WHEN e.final = 'queued' THEN 'next_turn'
         WHEN m.id = ANY($4::uuid[]) OR e.elsewhere THEN 'unanswered' END
     FROM ended e WHERE m.id = e.id`,
    [
      runId,
      TAKEN_IN_EVENTS,
      end.stopped,
      end.unknown ?? [],
      end.handed ?? [],
      end.topRunId ?? runId,
    ],
  );
}

export async function missedMessage(
  db: Queryable,
  conversationId: string,
  id: string,
): Promise<MemberMessage | null> {
  const { rows } = await db.query<MemberMessageRow>(
    `SELECT * FROM member_messages
     WHERE id = $1 AND conversation_id = $2 AND status = 'missed' AND message_id IS NULL
     FOR UPDATE`,
    [id, conversationId],
  );
  return rows[0] ? toMemberMessage(rows[0]) : null;
}

export async function settleLeftoversOfStoppedRuns(
  db: Queryable,
  conversationId: string,
): Promise<void> {
  await db.query(
    `UPDATE member_messages m SET status = 'missed', delay = 'unanswered'
     FROM runs holder
     WHERE m.conversation_id = $1 AND m.message_id IS NULL AND m.status = 'queued'
       AND m.handed_at IS NOT NULL AND holder.id = COALESCE(m.handed_run_id, m.run_id)
       AND holder.status NOT IN ('queued', 'running', 'awaiting_approval')`,
    [conversationId],
  );
  await db.query(
    `UPDATE member_messages m
     SET status = CASE WHEN s.by_user THEN 'missed' ELSE m.status END,
       delay = CASE WHEN s.by_user THEN NULL ELSE 'next_turn' END,
       handed_at = NULL, handed_run_id = NULL
     FROM runs r, LATERAL (
       SELECT NOT EXISTS (
         SELECT 1 FROM member_messages i
         WHERE i.run_id = r.id AND i.status = 'interrupting') AS by_user) s
     WHERE m.conversation_id = $1 AND r.id = m.run_id AND m.message_id IS NULL
       AND ${notFollowUp('r')} AND m.status = 'queued'
       AND m.delay IS DISTINCT FROM 'next_turn'
       AND (m.urgency = 'now' OR r.parent_run_id IS NULL)
       AND r.cancel_requested_at IS NOT NULL
       AND r.status NOT IN ('queued', 'running', 'awaiting_approval')`,
    [conversationId],
  );
}

export async function urgentLeftovers(
  db: Queryable,
  conversationId: string,
): Promise<MemberMessage[]> {
  const { rows } = await db.query<MemberMessageRow>(
    `SELECT m.* FROM member_messages m JOIN runs r ON r.id = m.run_id
     WHERE m.conversation_id = $1 AND m.message_id IS NULL AND ${notFollowUp('r')}
       AND (m.status = 'interrupting'
         OR (m.status = 'queued' AND (m.urgency = 'now' OR r.parent_run_id IS NULL)
           AND r.status NOT IN ('queued', 'running', 'awaiting_approval')))
     ORDER BY m.created_at, m.id
     FOR UPDATE OF m`,
    [conversationId],
  );
  return rows.map(toMemberMessage);
}

export async function markMessageSent(
  db: Queryable,
  id: string,
  status: Extract<MemberMessageStatus, 'sent' | 'continued'>,
  messageId: string,
): Promise<void> {
  await db.query('UPDATE member_messages SET status = $2, message_id = $3 WHERE id = $1', [
    id,
    status,
    messageId,
  ]);
}
