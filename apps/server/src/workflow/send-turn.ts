import {
  startsWithCommand,
  type QueuedMessage,
  type SendMessageResponse,
} from '@spark-outpost/contracts';
import { addToQueue, alreadySent, assertMessageOwner } from '../persistence/chat-queue.ts';
import {
  insertConversation,
  MessageConflictError,
  sendInTransaction,
  type RunTarget,
  type SendMessageInput,
} from '../persistence/conversations.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { settleLeftoversOfStoppedRuns, urgentLeftovers } from '../persistence/member-messages.ts';
import { lockChat, nextInQueue, sendAfterStop, stoppedByUser } from '../persistence/queue-flow.ts';
import { chatSparkPaused } from '../persistence/spark-pause.ts';
import { turnCommands } from './chat-commands.ts';
import { drainQueue } from './queue-drain.ts';
import { turnToSteer } from './turn-to-steer.ts';

async function acceptedBefore(client: DbClient, request: SendMessageInput): Promise<boolean> {
  const { rows } = await client.query<{ content: string; attachment_ids: string[] }>(
    `SELECT content, attachment_ids FROM chat_queue WHERE id = $1
     UNION ALL SELECT body, attachment_ids FROM member_messages WHERE id = $1`,
    [request.id],
  );
  const asked = new Set(request.attachmentIds ?? []);
  const sameFiles = (ids: readonly string[]) =>
    new Set(ids).size === asked.size && ids.every((id) => asked.has(id));
  if (rows.some((row) => row.content !== request.content || !sameFiles(row.attachment_ids))) {
    throw new MessageConflictError(request.id);
  }
  return rows.length > 0;
}

async function othersGoFirst(client: DbClient, conversationId: string): Promise<boolean> {
  if (await chatSparkPaused(client, conversationId)) return false;
  await settleLeftoversOfStoppedRuns(client, conversationId);
  if ((await urgentLeftovers(client, conversationId)).length > 0) return true;
  return (await nextInQueue(client, conversationId)) !== null;
}

async function waitsItsTurn(
  client: DbClient,
  conversationId: string,
  request: SendMessageInput,
  workspaceId: string,
): Promise<boolean> {
  await insertConversation(client, workspaceId, conversationId);
  const chat = await lockChat(client, conversationId);
  if (!chat || chat.terminal || (await alreadySent(client, request.id))) return false;
  await assertMessageOwner(client, conversationId, request.id);
  if (await acceptedBefore(client, request)) return true;
  const running = await turnToSteer(client, conversationId, true);
  if (!running && !(await othersGoFirst(client, conversationId))) return false;
  const commands = await turnCommands(client, conversationId);
  await addToQueue(client, conversationId, {
    id: request.id,
    content: request.content,
    attachmentIds: request.attachmentIds,
    annotations: request.annotations as QueuedMessage['annotations'],
    fromCommand: startsWithCommand(request.content, commands),
  });
  if (chat.archived) {
    await client.query(
      'UPDATE conversations SET archived_at = NULL, auto_archived_days = NULL WHERE id = $1',
      [conversationId],
    );
  }
  if (running && (await stoppedByUser(client, running))) {
    await sendAfterStop(client, request.id, running);
  }
  return true;
}

export async function sendWhenFree(
  db: Db,
  conversationId: string,
  request: SendMessageInput,
  target: RunTarget,
  workspaceId: string,
): Promise<SendMessageResponse | null> {
  const sent = await withTransaction(db, async (client) =>
    (await waitsItsTurn(client, conversationId, request, workspaceId))
      ? null
      : sendInTransaction(client, conversationId, request, target),
  );
  if (!sent) await drainQueue(db, conversationId, async () => target);
  return sent;
}
