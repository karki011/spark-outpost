import type { Attachment, ChatAskKind } from '@spark-outpost/contracts';
import {
  attachmentFilesForMessages,
  attachmentsForMessages,
  type AttachmentFile,
} from '../persistence/attachments.ts';
import type { Db } from '../persistence/db.ts';
import { latestSparkSeed } from '../persistence/compactions.ts';
import type { ConversationTurn, TurnAttachment } from '../providers/provider.ts';
import { askHistoryLabel } from '../threads/message-prompt.ts';
import { WORKFLOW_START_COLUMN, withWorkflowStart } from '../crew-flows/workflow-origin.ts';
import type { ChatSeed } from './run-input.ts';

interface HistoryRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: Date;
  ask_kind: ChatAskKind | null;
  ask_from: string | null;
  from_chat: boolean;
  workflow_start: unknown;
}

const RESENT_ATTACHMENT_TURNS = 3;

const toTurnAttachment = ({ name, mediaType, kind, data }: AttachmentFile): TurnAttachment => ({
  name,
  mediaType,
  kind,
  data,
});

function asStored(row: HistoryRow): string {
  if (!row.from_chat) return withWorkflowStart(row.content, row.workflow_start);
  const ask = { id: row.id, kind: row.ask_kind ?? 'message', fromTitle: row.ask_from ?? '' };
  return askHistoryLabel(ask, row.content);
}

function withEarlierMentions(content: string, attachments: readonly Attachment[]): string {
  if (attachments.length === 0) return content;
  const mentions = attachments.map((attachment) => `[Earlier attachment: ${attachment.name}]`);
  return [content, ...mentions].join('\n');
}

function resentMessageIds(rows: readonly HistoryRow[]): Set<string> {
  return new Set(
    rows
      .filter((row) => row.role === 'user')
      .slice(-RESENT_ATTACHMENT_TURNS)
      .map((row) => row.id),
  );
}

async function loadHistory(
  db: Db,
  rows: readonly HistoryRow[],
  currentMessageId: string,
): Promise<{ history: ConversationTurn[]; attachments: TurnAttachment[] }> {
  const resent = resentMessageIds(rows);
  const earlierIds = rows.filter((row) => !resent.has(row.id)).map((row) => row.id);
  const [files, earlier] = await Promise.all([
    attachmentFilesForMessages(db, [currentMessageId, ...resent]),
    attachmentsForMessages(db, earlierIds),
  ]);
  const history = rows.map((row): ConversationTurn => {
    const resentFiles = resent.has(row.id) ? files.get(row.id) : undefined;
    if (resentFiles) {
      return {
        role: row.role,
        content: asStored(row),
        attachments: resentFiles.map(toTurnAttachment),
      };
    }
    return {
      role: row.role,
      content: withEarlierMentions(asStored(row), earlier.get(row.id) ?? []),
    };
  });
  return { history, attachments: (files.get(currentMessageId) ?? []).map(toTurnAttachment) };
}

function since(rows: HistoryRow[], from: Date | null): HistoryRow[] {
  return from ? rows.filter((row) => row.created_at > from) : rows;
}

async function chatSeed(
  db: Db,
  conversationId: string,
  rows: readonly HistoryRow[],
): Promise<ChatSeed | null> {
  const stored = await latestSparkSeed(db, conversationId);
  if (!stored) return null;
  const covered = stored.lastMessageId
    ? rows.findIndex((row) => row.id === stored.lastMessageId)
    : -1;
  return { text: stored.summary, historyFrom: covered + 1 };
}

export async function runHistory(
  db: Db,
  row: {
    voice_pilot: boolean;
    user_message_id: string;
    conversation_id: string;
    agent_cycle: boolean;
    assistant_history_from: Date | null;
  },
  historyScope: 'prior' | 'completed',
) {
  if (row.voice_pilot) return { history: [], attachments: [], seed: null, previousMessageId: null };
  const { rows } = await db.query<HistoryRow>(
    `SELECT m.id, m.role, m.content, m.created_at,
            ask.kind AS ask_kind, COALESCE(ac.title, ask.from_title) AS ask_from,
            m.role = 'user' AND (ask.id IS NOT NULL OR EXISTS (
              SELECT 1 FROM runs hr
              WHERE hr.user_message_id = m.id AND hr.parent_run_id IS NULL
                AND hr.source = 'chat'
            )) AS from_chat, ${WORKFLOW_START_COLUMN}
     FROM messages m
     LEFT JOIN chat_asks ask ON ask.id = m.id AND m.role = 'user'
     LEFT JOIN conversations ac ON ac.id = ask.from_conversation_id
     WHERE m.conversation_id = $1
       AND ($3 OR m.created_at < (SELECT created_at FROM messages WHERE id = $2))
     ORDER BY m.created_at, m.id`,
    [row.conversation_id, row.user_message_id, historyScope === 'completed'],
  );
  const seed = row.assistant_history_from ? null : await chatSeed(db, row.conversation_id, rows);
  const visible = since(rows, row.assistant_history_from);
  const turns = row.agent_cycle
    ? { history: visible.map((m) => ({ role: m.role, content: asStored(m) })), attachments: [] }
    : await loadHistory(db, visible, row.user_message_id);
  return { ...turns, seed, previousMessageId: rows.at(-1)?.id ?? null };
}
