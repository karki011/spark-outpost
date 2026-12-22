import type { AgentCommand, AgentCommandsResponse } from '@spark-outpost/contracts';
import { allowedCommands } from '../agents/acp/slash-commands.ts';
import { resolveChatSettings } from '../persistence/chat-settings.ts';
import { chatTurn } from '../persistence/chat-turns.ts';
import type { Queryable } from '../persistence/db.ts';
import { latestChatCommands } from '../persistence/session-commands.ts';
import { resumesNextTurn } from './conversation-session.ts';

async function commandsOf(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  provider: string | null,
): Promise<AgentCommand[]> {
  if (!provider) return [];
  const latest = await latestChatCommands(db, workspaceId, conversationId, provider);
  return latest && resumesNextTurn(latest.closeReason) ? allowedCommands(latest.commands) : [];
}

export async function turnCommands(
  db: Queryable,
  conversationId: string,
): Promise<readonly AgentCommand[]> {
  const { rows } = await db.query<{ provider: string; workspace_id: string }>(
    `SELECT r.provider, c.workspace_id FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.conversation_id = $1 AND ${chatTurn('r')}
       AND r.status IN ('queued', 'running', 'awaiting_approval')
     ORDER BY r.created_at DESC LIMIT 1`,
    [conversationId],
  );
  const turn = rows[0];
  return turn ? commandsOf(db, turn.workspace_id, conversationId, turn.provider) : [];
}

export async function offeredCommands(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<AgentCommandsResponse> {
  const { provider } = await resolveChatSettings(db, conversationId);
  return {
    provider,
    commands: await commandsOf(db, workspaceId, conversationId, provider),
    turnCommands: [...(await turnCommands(db, conversationId))],
  };
}
