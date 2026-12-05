import type { MeetingChatSession } from '@spark-outpost/contracts';
import { ConversationMissingError, resolveChatSettings } from '../persistence/chat-settings.ts';
import type { Db } from '../persistence/db.ts';
import { conversationKey } from '../workflow/conversation-session.ts';

const NO_SESSION: MeetingChatSession = { session: null, lastRunId: null };

interface SessionRow {
  id: string;
  closed: boolean;
  run_id: string | null;
}

async function chatProvider(db: Db, conversationId: string): Promise<string | null> {
  try {
    return (await resolveChatSettings(db, conversationId)).provider;
  } catch (error) {
    if (error instanceof ConversationMissingError) return null;
    throw error;
  }
}

export async function meetingChatSession(
  db: Db,
  workspaceId: string,
  conversationId: string,
): Promise<MeetingChatSession> {
  const provider = await chatProvider(db, conversationId);
  if (!provider) return NO_SESSION;
  const { rows } = await db.query<SessionRow>(
    `SELECT s.id, s.closed_at IS NOT NULL AS closed, m.run_id
       FROM provider_sessions s
       JOIN conversations c ON c.id = s.conversation_id AND c.workspace_id = $3
       LEFT JOIN messages m ON m.id = s.last_message_id
      WHERE s.conversation_id = $1 AND s.agent_key = $2
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 1`,
    [conversationId, conversationKey(provider), workspaceId],
  );
  const latest = rows[0];
  if (!latest || latest.closed) return NO_SESSION;
  return { session: latest.id, lastRunId: latest.run_id };
}
