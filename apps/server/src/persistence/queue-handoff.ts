import { startsWithCommand } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { turnCommands } from '../workflow/chat-commands.ts';
import { PAUSED_BY_STOP } from './queue-pause.ts';
import { chatSparkPaused } from './spark-pause.ts';
import { runBackgroundWait, runWaitingOn } from './subagents.ts';

export const TYPED_BY_USER = `q.origin IS NULL
  AND q.spark_rule_card_id IS NULL AND q.continue_run_id IS NULL`;

async function typedBeforeCommand(
  db: Queryable,
  conversationId: string,
  skip: readonly string[],
  lock: '' | 'FOR UPDATE OF q' = '',
): Promise<string[]> {
  const { rows } = await db.query<{ id: string; content: string }>(
    `SELECT q.id, q.content FROM chat_queue q
     WHERE q.conversation_id = $1 AND ${TYPED_BY_USER} AND NOT ${PAUSED_BY_STOP}
       AND NOT q.id = ANY($2::uuid[])
     ORDER BY q.position, q.created_at, q.id ${lock}`,
    [conversationId, skip],
  );
  if (!rows.some((row) => row.content.trimStart().startsWith('/')))
    return rows.map((row) => row.id);
  const commands = await turnCommands(db, conversationId);
  const command = rows.findIndex((row) => startsWithCommand(row.content, commands));
  return (command < 0 ? rows : rows.slice(0, command)).map((row) => row.id);
}

export interface WaitingInQueue {
  id: string;
  usersOwn: boolean;
  fromChat: string | null;
  ownThreadWord: boolean;
}

export function threadWordsToHand(
  queue: readonly WaitingInQueue[],
  skip: readonly string[] = [],
): string[] {
  const handed: string[] = [];
  const keptBack = new Set<string>();
  for (const row of queue) {
    if (row.usersOwn) break;
    const inOrder = row.fromChat === null || !keptBack.has(row.fromChat);
    if (row.ownThreadWord && inOrder && !skip.includes(row.id)) handed.push(row.id);
    else if (row.fromChat !== null) keptBack.add(row.fromChat);
  }
  return handed;
}

const FROM_OWN_THREAD = `EXISTS (
  SELECT 1 FROM threads s
  WHERE s.conversation_id = a.from_conversation_id
    AND s.parent_conversation_id = q.conversation_id)`;

async function ownThreadWords(
  db: Queryable,
  conversationId: string,
  skip: readonly string[],
  lock: '' | 'FOR UPDATE OF q' = '',
): Promise<string[]> {
  const { rows } = await db.query<{
    id: string;
    users_own: boolean;
    from_chat: string | null;
    own_thread_word: boolean;
  }>(
    `SELECT q.id, a.from_conversation_id AS from_chat,
       q.origin IS DISTINCT FROM 'chat' AND q.origin IS DISTINCT FROM 'workflow' AS users_own,
       COALESCE(a.kind IN ('report', 'reply') AND a.delivered_as IS NULL
         AND a.settled_at IS NULL AND a.to_conversation_id = q.conversation_id
         AND ${FROM_OWN_THREAD}, false) AS own_thread_word
     FROM chat_queue q LEFT JOIN chat_asks a ON a.id = q.id
     WHERE q.conversation_id = $1
     ORDER BY q.position, q.created_at, q.id ${lock}`,
    [conversationId],
  );
  return threadWordsToHand(
    rows.map((row) => ({
      id: row.id,
      usersOwn: row.users_own,
      fromChat: row.from_chat,
      ownThreadWord: row.own_thread_word,
    })),
    skip,
  );
}

async function parkedOnBackgroundWork(db: Queryable, runId: string): Promise<boolean> {
  return (await runBackgroundWait(db, runId)) !== null;
}

export async function handQueueToWaitingTurn(
  db: Db,
  conversationId: string,
  runId: string,
  skip: readonly string[],
): Promise<string[]> {
  const typed = await typedBeforeCommand(db, conversationId, skip);
  if (typed.length === 0 && (await ownThreadWords(db, conversationId, skip)).length === 0) {
    return [];
  }
  if ((await runWaitingOn(db, runId)) === 0) return [];
  return withTransaction(db, async (client) => {
    const chat = await client.query<{ archived: boolean }>(
      'SELECT archived_at IS NOT NULL AS archived FROM conversations WHERE id = $1 FOR UPDATE',
      [conversationId],
    );
    if (chat.rows[0]?.archived !== false) return [];
    if (await chatSparkPaused(client, conversationId)) return [];
    const live = await client.query<{ status: string }>(
      `SELECT status FROM runs WHERE id = $1 AND cancel_requested_at IS NULL
         AND status IN ('queued', 'running', 'awaiting_approval') FOR KEY SHARE`,
      [runId],
    );
    if (live.rowCount !== 1) return [];
    if ((await runWaitingOn(client, runId)) === 0) return [];
    const typedNow = await typedBeforeCommand(client, conversationId, skip, 'FOR UPDATE OF q');
    const takesThreadWords =
      typedNow.length === 0 &&
      live.rows[0]?.status === 'running' &&
      (await parkedOnBackgroundWork(client, runId));
    const ids = takesThreadWords
      ? await ownThreadWords(client, conversationId, skip, 'FOR UPDATE OF q')
      : typedNow;
    const { rows } = await client.query<{ id: string }>(
      `WITH moved AS (
         DELETE FROM chat_queue q
         WHERE q.conversation_id = $1 AND q.id = ANY($3::uuid[])
         RETURNING q.*
       )
       INSERT INTO member_messages
         (id, conversation_id, run_id, body, urgency, attachment_ids, annotations, created_at)
       SELECT id, conversation_id, $2, content, 'now', attachment_ids, annotations,
         now() + (row_number() OVER (ORDER BY position, created_at, id)) * interval '1 millisecond'
       FROM moved
       RETURNING id`,
      [conversationId, runId, ids],
    );
    return rows.map((row) => row.id);
  });
}
