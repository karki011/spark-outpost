import { startsWithCommand } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { turnCommands } from '../workflow/chat-commands.ts';
import { PAUSED_BY_STOP } from './queue-pause.ts';
import { chatSparkPaused } from './spark-pause.ts';
import { runWaitingOn } from './subagents.ts';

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

export async function handQueueToWaitingTurn(
  db: Db,
  conversationId: string,
  runId: string,
  skip: readonly string[],
): Promise<string[]> {
  if ((await typedBeforeCommand(db, conversationId, skip)).length === 0) return [];
  if ((await runWaitingOn(db, runId)) === 0) return [];
  return withTransaction(db, async (client) => {
    const chat = await client.query<{ archived: boolean }>(
      'SELECT archived_at IS NOT NULL AS archived FROM conversations WHERE id = $1 FOR UPDATE',
      [conversationId],
    );
    if (chat.rows[0]?.archived !== false) return [];
    if (await chatSparkPaused(client, conversationId)) return [];
    const live = await client.query(
      `SELECT 1 FROM runs WHERE id = $1 AND cancel_requested_at IS NULL
         AND status IN ('queued', 'running', 'awaiting_approval') FOR KEY SHARE`,
      [runId],
    );
    if (live.rowCount !== 1) return [];
    if ((await runWaitingOn(client, runId)) === 0) return [];
    const ids = await typedBeforeCommand(client, conversationId, skip, 'FOR UPDATE OF q');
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
