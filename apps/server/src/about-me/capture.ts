import { aboutMeLineFrom as lineFrom } from '@spark-outpost/contracts';
import { recordAssistantEvent } from '../companion/assistant-events.ts';
import { SAID_BY_THE_USER, captureMemoryCommand } from '../memory/chat-command.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { userWroteTurn } from '../spark-mcp/actions/action-policy.ts';
import type { Captured } from './activity.ts';
import { askSparkNote } from './lines.ts';
import { addLine, sendableTexts } from './store.ts';

interface SaidRow {
  message_id: string;
  content: string;
  conversation_id: string;
  source: string | null;
}

async function saidInChat(db: Db, workspaceId: string, runId: string) {
  const { rows } = await db.query<SaidRow>(
    `SELECT m.id AS message_id, m.content, c.id AS conversation_id, r.source
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN messages m ON m.id = r.user_message_id
     WHERE r.id = $1 AND c.workspace_id = $2 AND r.parent_run_id IS NULL AND m.role = 'user'
       AND c.kind = 'chat' AND c.session_type = 'chat'
       AND NOT EXISTS (
         SELECT 1 FROM profiles pf
         WHERE pf.workspace_id = c.workspace_id AND pf.assistant_conversation_id = c.id)`,
    [runId, workspaceId],
  );
  const said = rows[0];
  return said && SAID_BY_THE_USER.has(said.source) ? said : null;
}

export async function captureFromChatTurn(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<Captured | null> {
  if ((await captureMemoryCommand(db, workspaceId, runId)) !== 'none') return null;
  const said = await saidInChat(db, workspaceId, runId);
  const text = said ? lineFrom(said.content) : null;
  if (!said || !text || !(await userWroteTurn(db, runId))) return null;
  const lineId = newId();
  const outcome = await withTransaction(db, (client) =>
    addLine(client, workspaceId, {
      id: lineId,
      text,
      conversationId: said.conversation_id,
      messageId: said.message_id,
    }),
  );
  if (outcome === 'added') return { outcome, lineId, text };
  return outcome === 'full' ? { outcome } : null;
}

export async function aboutMeForAskSpark(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ id: string; content: string; conversation_id: string }>(
    `SELECT m.id, m.content, r.conversation_id FROM runs r
     JOIN messages m ON m.id = r.user_message_id
     WHERE r.id = $1 AND r.parent_run_id IS NULL AND m.role = 'user'`,
    [runId],
  );
  const message = rows[0];
  const named = await captureMemoryCommand(db, workspaceId, runId);
  const text = message && named === 'none' ? lineFrom(message.content) : null;
  if (message && text) {
    const outcome = await withTransaction(db, (client) =>
      addLine(client, workspaceId, {
        text,
        conversationId: message.conversation_id,
        messageId: message.id,
      }),
    );
    if (outcome === 'added') await recordAssistantEvent(db, workspaceId, 'fact_added', text, runId);
  }
  return askSparkNote(await sendableTexts(db, workspaceId));
}
