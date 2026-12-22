import type { ChatAsk, ChatAskDelivered } from '@spark-outpost/contracts';
import { addToQueue, alreadySent, QueueError } from '../persistence/chat-queue.ts';
import { endUndeliveredAsk, getChatAsk } from '../persistence/chat-asks.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { isSettledThread, SETTLED_BEFORE_REPLY } from '../persistence/thread-settle.ts';
import { getThread } from '../persistence/threads.ts';
import { drainQueue, type ResolveTarget } from '../workflow/queue-drain.ts';
import { endNoReplyIn } from './asks.ts';

type Handed = 'steered' | 'queued' | 'started' | 'closed';

async function exists(db: Queryable, table: 'chat_queue' | 'member_messages', id: string) {
  const { rowCount } = await db.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id]);
  return rowCount === 1;
}

async function endForSettled(client: Queryable, ask: ChatAsk): Promise<void> {
  const parentId = (await getThread(client, ask.to.id))?.parentConversationId ?? null;
  if (parentId !== null && ask.from.id === parentId) {
    await endUndeliveredAsk(client, ask.id, SETTLED_BEFORE_REPLY);
  } else {
    await endNoReplyIn(client, ask, SETTLED_BEFORE_REPLY);
  }
}

async function hand(db: Db, askId: string): Promise<{ ask: ChatAsk; handed: Handed } | null> {
  const found = await getChatAsk(db, askId);
  if (!found) return null;
  return withTransaction(db, async (client) => {
    await client.query('SELECT id FROM conversations WHERE id = $1 FOR UPDATE', [found.to.id]);
    const ask = await getChatAsk(client, askId);
    if (!ask) return null;
    if (await alreadySent(client, ask.id)) return { ask, handed: 'started' };
    if (ask.deliveredAs !== null || ask.settledAt !== null) return { ask, handed: 'closed' };
    if (await isSettledThread(client, ask.to.id)) {
      await endForSettled(client, ask);
      return { ask, handed: 'closed' };
    }
    if (await exists(client, 'member_messages', ask.id)) return { ask, handed: 'steered' };
    if (await exists(client, 'chat_queue', ask.id)) return { ask, handed: 'queued' };
    await addToQueue(client, ask.to.id, { id: ask.id, content: ask.body, origin: 'chat' });
    return { ask, handed: 'queued' };
  });
}

export async function deliverAsk(
  db: Db,
  askId: string,
  resolveTarget: ResolveTarget,
): Promise<ChatAskDelivered> {
  let handed: { ask: ChatAsk; handed: Handed } | null;
  try {
    handed = await hand(db, askId);
  } catch (error) {
    if (error instanceof QueueError) return 'queued';
    throw error;
  }
  if (!handed) return 'queued';
  if (handed.handed === 'closed') return handed.ask.deliveredAs === 'steer' ? 'steered' : 'started';
  if (handed.handed !== 'queued') return handed.handed;
  await drainQueue(db, handed.ask.to.id, resolveTarget).catch((error: unknown) =>
    console.error(`A message between chats waits in its queue (${errorName(error)}).`),
  );
  return (await alreadySent(db, askId)) ? 'started' : 'queued';
}

export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
