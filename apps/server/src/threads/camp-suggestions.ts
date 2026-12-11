import { SUGGESTED_THREADS, type SuggestedThread } from '@spark-outpost/contracts';
import { redactText, storableText } from '../audit/redact.ts';
import { openCampConversation } from '../persistence/camp-conversations.ts';
import { getChatAsk, insertChatAsk } from '../persistence/chat-asks.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { insertSuggestions, newSuggestionIds } from '../persistence/thread-suggestions.ts';
import { auditAskEnd, storedMessage } from './asks.ts';
import { replySuggestions, suggestionLines } from './report.ts';

export const SUGGESTIONS_MIGRATION = '0339_thread_suggestions.sql';
const UNIQUE_VIOLATION = '23505';

const CAMP_CHAT = `c.kind = 'chat' AND c.session_type <> 'terminal'
  AND NOT EXISTS (SELECT 1 FROM projects own WHERE own.camp_conversation_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM threads t
                  WHERE t.conversation_id = c.id AND t.parent_conversation_id IS NOT NULL)`;

const FIRST_PROJECT = `JOIN LATERAL (
    SELECT cp.project_id FROM conversation_projects cp
    WHERE cp.conversation_id = c.id ORDER BY cp.position LIMIT 1
  ) first ON true
  JOIN projects p ON p.id = first.project_id`;

interface EndedTurn {
  run_id: string;
  conversation_id: string;
  workspace_id: string;
  title: string;
  project_id: string;
  camp_conversation_id: string | null;
  reply: string;
}

export async function suggestsThreads(db: Queryable, conversationId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM conversations c ${FIRST_PROJECT} WHERE c.id = $1 AND ${CAMP_CHAT}`,
    [conversationId],
  );
  return rowCount === 1;
}

async function endedTurns(db: Queryable): Promise<EndedTurn[]> {
  const { rows } = await db.query<EndedTurn>(
    `SELECT r.id AS run_id, c.id AS conversation_id, c.workspace_id, c.title,
       p.id AS project_id, p.camp_conversation_id,
       COALESCE(said.final_reply, said.content, '') AS reply
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     ${FIRST_PROJECT}
     JOIN LATERAL (
       SELECT m.content, m.final_reply FROM messages m
       WHERE m.run_id = r.id AND m.role = 'assistant'
       ORDER BY m.created_at, m.id LIMIT 1
     ) said ON true
     WHERE r.parent_run_id IS NULL AND r.status = 'succeeded'
       AND r.source IS DISTINCT FROM 'chat' AND r.source IS DISTINCT FROM 'workflow'
       AND r.finished_at > GREATEST(now() - interval '1 day', COALESCE(
         (SELECT applied_at FROM schema_migrations WHERE name = $1), '-infinity'::timestamptz))
       AND c.archived_at IS NULL AND ${CAMP_CHAT}
       AND COALESCE(said.final_reply, said.content, '') ~* 'suggested threads'
       AND NOT EXISTS (SELECT 1 FROM chat_asks a WHERE a.from_run_id = r.id AND a.kind = 'suggestion')
     ORDER BY r.finished_at, r.id`,
    [SUGGESTIONS_MIGRATION],
  );
  return rows;
}

function suggestionBody(suggested: readonly SuggestedThread[], ids: readonly string[]): string {
  return [`${SUGGESTED_THREADS}:`, ...suggestionLines(suggested, ids)].join('\n');
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === UNIQUE_VIOLATION;
}

async function sendOne(db: Db, turn: EndedTurn): Promise<string | null> {
  const suggested = replySuggestions(storableText(redactText(turn.reply)));
  if (suggested.length === 0) return null;
  const campId =
    turn.camp_conversation_id ??
    (await openCampConversation(db, turn.workspace_id, turn.project_id));
  const id = newId();
  const ids = newSuggestionIds(suggested.length);
  try {
    await withTransaction(db, async (client) => {
      await insertChatAsk(client, {
        id,
        workspaceId: turn.workspace_id,
        kind: 'suggestion',
        fromConversationId: turn.conversation_id,
        fromRunId: turn.run_id,
        fromTitle: turn.title,
        toConversationId: campId,
        body: storedMessage(suggestionBody(suggested, ids)),
        replyTo: null,
        wantsReply: false,
        report: null,
      });
      await insertSuggestions(client, id, suggested, ids);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
  const ask = await getChatAsk(db, id);
  if (ask) await auditAskEnd(db, ask, 'suggestion', 'its turn ended with suggested threads');
  return id;
}

export async function sendCampSuggestions(db: Db): Promise<number> {
  let sent = 0;
  for (const turn of await endedTurns(db)) {
    if (await sendOne(db, turn)) sent += 1;
  }
  return sent;
}
