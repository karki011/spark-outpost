import { CHAT_READING_TOOLS, runConversation } from '../persistence/observations.ts';
import type { SparkToolContext } from './tool.ts';
import { chatIdFor } from './tools/chat-tools.ts';

function namedChat(context: SparkToolContext, chat: unknown): string | null {
  if (typeof chat !== 'string') return null;
  try {
    return chatIdFor(context.scope, chat);
  } catch {
    return null;
  }
}

async function namedRunChat(context: SparkToolContext, run: unknown): Promise<string | null> {
  if (typeof run !== 'string') return null;
  return runConversation(context.deps.db, context.scope.workspaceId, run).catch(() => null);
}

function searchesChats(args: object): boolean {
  const { query } = args as { query?: unknown };
  return typeof query === 'string' && query.trim() !== '';
}

export async function readsAnotherChat(
  tool: string,
  args: unknown,
  context: SparkToolContext,
): Promise<boolean> {
  if (typeof args !== 'object' || args === null) return false;
  if (tool === 'spark_chats') return searchesChats(args);
  if (!CHAT_READING_TOOLS.has(tool)) return false;
  const named = args as { chat?: unknown; run?: unknown };
  const own = context.scope.conversationId;
  if (named.run !== undefined && (await namedRunChat(context, named.run)) !== own) return true;
  return named.chat !== undefined && namedChat(context, named.chat) !== own;
}
