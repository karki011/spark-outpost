import { QUEUE_LIMIT, type QueuedMessage } from '@spark-outpost/contracts';
import { validateQueuedAttachments } from './queued-attachments.ts';
import { OWN_THREAD_WORD, threadWordsToHand } from './queue-handoff.ts';
import { PAUSED_BY_STOP } from './queue-pause.ts';
import { rememberRemoteMessage } from '../remote/run-mark.ts';
import { withTransaction, type Db, type DbClient, type Queryable } from './db.ts';
import { signalChatTurns } from './run-signals.ts';
import { reopenThread } from './thread-settle.ts';

export class QueueError extends Error {
  constructor(
    readonly status: 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

interface QueueRow {
  id: string;
  content: string;
  position: number;
  continue_run_id: string | null;
  created_at: Date;
  spark_rule_card_id?: string | null;
  origin?: QueuedMessage['origin'] | null;
  from_chat?: string | null;
  from_chat_id?: string | null;
  ask_kind?: string | null;
  own_thread_word?: boolean;
  suggested?: string[] | null;
  from_command?: boolean;
  paused?: boolean;
  attachment_ids?: string[];
  annotations?: QueuedMessage['annotations'];
}

function suggestedLine(titles: readonly string[] | null | undefined): string | null {
  return titles?.length ? `Suggested threads: ${titles.join(', ')}` : null;
}

const THREAD_NOTES = new Set(['report', 'wrap_up', 'suggestion']);

function threadNote(row: QueueRow): QueuedMessage['threadNote'] {
  return row.ask_kind && THREAD_NOTES.has(row.ask_kind)
    ? (row.ask_kind as QueuedMessage['threadNote'])
    : undefined;
}

function shownContent(row: QueueRow): string {
  const note = threadNote(row);
  if (!note) return row.content;
  if (note === 'wrap_up') return 'Spark asks this chat’s agent to sum up its threads';
  const from = row.from_chat ? `“${row.from_chat}”` : 'a thread';
  const suggested = suggestedLine(row.suggested);
  const lead = note === 'report' ? `${from} finished its turn` : `From ${from}`;
  return suggested ? `${lead} · ${suggested}` : lead;
}

function toQueued(row: QueueRow, reachesWaitingAgent = false): QueuedMessage {
  return {
    id: row.id,
    content: shownContent(row),
    position: row.position,
    continueRunId: row.continue_run_id,
    createdAt: row.created_at.toISOString(),
    ...(row.spark_rule_card_id ? { sparkRuleCardId: row.spark_rule_card_id } : {}),
    ...(row.origin ? { origin: row.origin } : {}),
    ...(row.from_chat ? { fromChat: row.from_chat } : {}),
    ...(threadNote(row) ? { threadNote: threadNote(row) } : {}),
    ...(reachesWaitingAgent ? { reachesWaitingAgent: true } : {}),
    ...(row.from_command ? { fromCommand: true } : {}),
    ...(row.paused ? { paused: true } : {}),
    ...(row.annotations?.length ? { annotations: row.annotations } : {}),
    ...(row.attachment_ids?.length ? { attachmentIds: row.attachment_ids } : {}),
  };
}

export interface NewQueued {
  id: string;
  content: string;
  sparkRuleCardId?: string | null;
  origin?: QueuedMessage['origin'];
  fromCommand?: boolean | undefined;
  createdAt?: string | undefined;
  attachmentIds?: readonly string[] | undefined;
  annotations?: QueuedMessage['annotations'];
}

export async function listQueue(db: Queryable, conversationId: string): Promise<QueuedMessage[]> {
  const { rows } = await db.query<QueueRow>(
    `SELECT q.*, ${PAUSED_BY_STOP} AS paused,
       (SELECT COALESCE(sender.title, a.from_title) FROM chat_asks a
        LEFT JOIN conversations sender ON sender.id = a.from_conversation_id
        WHERE a.id = q.id) AS from_chat,
       (SELECT a.kind FROM chat_asks a WHERE a.id = q.id) AS ask_kind,
       (SELECT a.from_conversation_id FROM chat_asks a WHERE a.id = q.id) AS from_chat_id,
       COALESCE((SELECT ${OWN_THREAD_WORD} FROM chat_asks a WHERE a.id = q.id), false)
         AS own_thread_word,
       (SELECT array_agg(s.title ORDER BY s.position) FROM thread_suggestions s
        WHERE s.ask_id = q.id) AS suggested
     FROM chat_queue q WHERE q.conversation_id = $1 ORDER BY q.position, q.created_at, q.id`,
    [conversationId],
  );
  const handed = new Set(
    threadWordsToHand(
      rows.map((row) => ({
        id: row.id,
        usersOwn: row.origin !== 'chat' && row.origin !== 'workflow',
        fromChat: row.from_chat_id ?? null,
        ownThreadWord: row.own_thread_word === true,
      })),
    ),
  );
  return rows.map((row) => toQueued(row, handed.has(row.id)));
}

export async function assertMessageOwner(
  db: Queryable,
  conversationId: string,
  messageId: string,
): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [messageId]);
  const owners = await db.query<{ conversation_id: string }>(
    `SELECT conversation_id FROM messages WHERE id = $1
     UNION ALL SELECT conversation_id FROM member_messages WHERE id = $1
     UNION ALL SELECT conversation_id FROM chat_queue WHERE id = $1`,
    [messageId],
  );
  if (owners.rows.some((row) => row.conversation_id !== conversationId))
    throw new QueueError(409, 'That message ID belongs to another chat.');
}

export async function alreadySent(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM messages WHERE id = $1', [id]);
  return rowCount === 1;
}

export type QueuePlace = 'back' | 'front';

const PLACED_POSITION: Record<QueuePlace, string> = {
  back: 'COALESCE(MAX(position), 0) + 1',
  front: 'COALESCE(MIN(position), 1) - 1',
};

export async function addToQueue(
  db: Db | DbClient,
  conversationId: string,
  item: NewQueued,
  place: QueuePlace = 'back',
): Promise<void> {
  if ('release' in db) return addInTransaction(db, conversationId, item, place);
  return withTransaction(db, (client) => addInTransaction(client, conversationId, item, place));
}

async function addInTransaction(
  db: Queryable,
  conversationId: string,
  item: NewQueued,
  place: QueuePlace,
): Promise<void> {
  const session = await db.query<{ session_type: string }>(
    'SELECT session_type FROM conversations WHERE id = $1 FOR UPDATE',
    [conversationId],
  );
  if (session.rows[0]?.session_type === 'terminal')
    throw new QueueError(409, 'Send messages in this session’s terminal.');
  await assertMessageOwner(db, conversationId, item.id);
  if (await alreadySent(db, item.id)) return;
  const accepted = await db.query('SELECT 1 FROM member_messages WHERE id = $1', [item.id]);
  if (accepted.rowCount)
    throw new QueueError(409, 'This message was already accepted. Send a new message instead.');
  await validateQueuedAttachments(
    db,
    conversationId,
    item.id,
    item.attachmentIds,
    item.annotations,
  );
  const { rows } = await db.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM chat_queue WHERE conversation_id = $1',
    [conversationId],
  );
  if ((rows[0]?.count ?? 0) >= QUEUE_LIMIT) {
    throw new QueueError(409, `The queue holds ${QUEUE_LIMIT} messages. Send or remove one first.`);
  }
  const { rowCount: added } = await db.query(
    `INSERT INTO chat_queue (id, conversation_id, position, content,
       spark_rule_card_id, origin, attachment_ids, annotations, from_command, created_at)
     SELECT $1, $2, ${PLACED_POSITION[place]}, $3, $4, $5, $6, $7, $8,
       COALESCE($9::timestamptz, now())
     FROM chat_queue WHERE conversation_id = $2
     ON CONFLICT (id) DO NOTHING`,
    [
      item.id,
      conversationId,
      item.content,
      item.sparkRuleCardId ?? null,
      item.origin ?? null,
      [...(item.attachmentIds ?? [])],
      JSON.stringify(item.annotations ?? []),
      item.fromCommand === true,
      item.createdAt ?? null,
    ],
  );
  await assertMessageOwner(db, conversationId, item.id);
  if (added === 1 && !item.origin && !item.sparkRuleCardId) await reopenThread(db, conversationId);
  await rememberRemoteMessage(db, item.id);
  if (added === 1) await signalChatTurns(db, conversationId);
}

interface KeptRow {
  spark_rule_card_id: string | null;
  origin: string | null;
}

function uneditableReason(row: KeptRow): string {
  if (row.origin === 'chat') {
    return 'A message from another chat can’t be edited. Remove it instead.';
  }
  if (row.origin === 'workflow') {
    return 'A workflow’s report can’t be edited. Remove it instead.';
  }
  if (row.spark_rule_card_id) {
    return 'A retry from a Spark rules card can’t be edited. Remove it instead.';
  }
  return 'Keep a message or an attachment.';
}

export async function editQueued(
  db: Queryable,
  conversationId: string,
  id: string,
  content: string,
): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE chat_queue SET content = $3, updated_at = now()
     WHERE conversation_id = $1 AND id = $2
       AND spark_rule_card_id IS NULL
       AND origin IS DISTINCT FROM 'chat'
       AND origin IS DISTINCT FROM 'workflow'
       AND (length($3) > 0 OR cardinality(attachment_ids) > 0)`,
    [conversationId, id, content],
  );
  if (rowCount === 1) return;
  const kept = await db.query<KeptRow>(
    `SELECT spark_rule_card_id, origin FROM chat_queue
     WHERE conversation_id = $1 AND id = $2`,
    [conversationId, id],
  );
  const row = kept.rows[0];
  if (row) throw new QueueError(409, uneditableReason(row));
  throw new QueueError(404, 'That message has already been sent.');
}

function sameIds(current: readonly string[], wanted: readonly string[]): boolean {
  const unique = new Set(wanted);
  return (
    unique.size === wanted.length &&
    current.length === wanted.length &&
    current.every((id) => unique.has(id))
  );
}

export async function reorderQueue(
  db: Db,
  conversationId: string,
  ids: readonly string[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM chat_queue WHERE conversation_id = $1',
      [conversationId],
    );
    const current = rows.map((row) => row.id);
    if (!sameIds(current, ids)) {
      throw new QueueError(409, 'The queue changed while you moved a message. Try again.');
    }
    await client.query(
      `UPDATE chat_queue q SET position = ordered.position, updated_at = now()
       FROM unnest($2::uuid[]) WITH ORDINALITY AS ordered(id, position)
       WHERE q.conversation_id = $1 AND q.id = ordered.id`,
      [conversationId, ids],
    );
  });
}

export async function takeQueued(
  db: Queryable,
  conversationId: string,
  id: string | null,
): Promise<QueuedMessage | null> {
  const { rows } = await db.query<QueueRow>(
    `DELETE FROM chat_queue WHERE id = (
       SELECT q.id FROM chat_queue q
       WHERE q.conversation_id = $1
         AND (q.id = $2 OR $2::uuid IS NULL)
       ORDER BY q.position, q.created_at, q.id LIMIT 1
       FOR UPDATE OF q
     ) RETURNING *`,
    [conversationId, id],
  );
  return rows[0] ? toQueued(rows[0]) : null;
}
