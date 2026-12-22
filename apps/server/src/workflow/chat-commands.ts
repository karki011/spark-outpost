import type { AgentCommand, AgentCommandsResponse } from '@spark-outpost/contracts';
import { allowedCommands } from '../agents/acp/slash-commands.ts';
import { resolveChatSettings } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { latestChatCommands } from '../persistence/session-commands.ts';
import { resumesNextTurn } from './conversation-session.ts';

export async function offeredCommands(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<AgentCommandsResponse> {
  const { provider } = await resolveChatSettings(db, conversationId);
  const latest = provider
    ? await latestChatCommands(db, workspaceId, conversationId, provider)
    : null;
  const commands = latest && resumesNextTurn(latest.closeReason) ? latest.commands : [];
  return { provider, commands: allowedCommands(commands) };
}

export async function chatCommands(
  db: Queryable,
  conversationId: string,
): Promise<readonly AgentCommand[]> {
  const { rows } = await db.query<{ workspace_id: string }>(
    'SELECT workspace_id FROM conversations WHERE id = $1',
    [conversationId],
  );
  const workspaceId = rows[0]?.workspace_id;
  return workspaceId ? (await offeredCommands(db, workspaceId, conversationId)).commands : [];
}
