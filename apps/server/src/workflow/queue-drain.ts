import {
  queuedPlanChange,
  startsWithCommand,
  type QueuedMessage,
  type SendNowOutcome,
} from '@spark-outpost/contracts';
import { validateQueuedAttachments } from '../persistence/queued-attachments.ts';
import { resolveRunTarget } from '../api/run-target.ts';
import { BadRequestError } from '../api/validation.ts';
import {
  addToQueue,
  assertMessageOwner,
  alreadySent,
  QueueError,
  takeQueued,
} from '../persistence/chat-queue.ts';
import { TYPED_BY_USER } from '../persistence/queue-handoff.ts';
import { isOpenChatAsk, markChatAskDelivered } from '../persistence/chat-asks.ts';
import { turnCommands } from './chat-commands.ts';
import { chatSparkPaused, sparkPausedForChat } from '../persistence/spark-pause.ts';
import { reopenThread } from '../persistence/thread-settle.ts';
import { sendInTransaction, type RunTarget } from '../persistence/conversations.ts';
import { markRuleRetry } from '../persistence/spark-rules.ts';
import { rememberRemoteMessage } from '../remote/run-mark.ts';
import { withTransaction, type Db, type DbClient, type Queryable } from '../persistence/db.ts';
import { stopUsageWait } from './stop-run.ts';
import {
  getMemberMessage,
  insertMemberMessage,
  markMessageSent,
  missedMessage,
  removeMemberMessages,
  settleLeftoversOfStoppedRuns,
  urgentLeftovers,
} from '../persistence/member-messages.ts';
import { chatTurn, notFollowUp } from '../persistence/chat-turns.ts';

export type ResolveTarget = (conversationId: string) => Promise<RunTarget>;
export type DrainOutcome = 'sent' | 'busy' | 'paused' | 'held' | 'archived' | 'empty';

const ACTIVE = `('queued', 'running', 'awaiting_approval')`;

async function activeTurn(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
       AND status IN ${ACTIVE}
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

interface LastTurn {
  status: string;
  created_at: Date;
}

async function lastTurn(db: Queryable, conversationId: string): Promise<LastTurn | null> {
  const { rows } = await db.query<LastTurn>(
    `SELECT status, created_at FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

async function lastTurnSucceeded(db: Queryable, conversationId: string): Promise<boolean> {
  const turn = await lastTurn(db, conversationId);
  return !turn || turn.status === 'succeeded';
}

const TYPED_AFTER_STOP = `${TYPED_BY_USER} AND (
  SELECT q.after_stop_of IS NOT DISTINCT FROM r.id OR q.created_at >= r.cancel_requested_at
  FROM runs r
  WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
  ORDER BY r.created_at DESC LIMIT 1)`;

async function typedAfterStop(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT q.id FROM chat_queue q WHERE q.conversation_id = $1 AND ${TYPED_AFTER_STOP}
     ORDER BY q.position, q.created_at, q.id LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

async function changesLastPlan(
  db: Queryable,
  conversationId: string,
  queued: QueuedMessage | null | undefined,
): Promise<boolean> {
  if (!queued) return false;
  const turn = await lastTurn(db, conversationId);
  return turn !== null && queuedPlanChange(queued, turn.created_at.toISOString());
}

interface LockedChat {
  archived: boolean;
}

async function lockChat(db: Queryable, conversationId: string): Promise<LockedChat | null> {
  const { rows } = await db.query<LockedChat>(
    'SELECT archived_at IS NOT NULL AS archived FROM conversations WHERE id = $1 FOR UPDATE',
    [conversationId],
  );
  return rows[0] ?? null;
}

async function lockConversation(db: Queryable, conversationId: string): Promise<boolean> {
  return (await lockChat(db, conversationId)) !== null;
}

function queuedSource(item: Pick<QueuedMessage, 'sparkRuleCardId' | 'origin'>) {
  if (item.sparkRuleCardId) return 'spark_rule';
  return item.origin ?? 'queue';
}

async function sendQueued(
  db: Queryable,
  conversationId: string,
  item: Pick<
    QueuedMessage,
    'id' | 'content' | 'sparkRuleCardId' | 'origin' | 'attachmentIds' | 'annotations'
  >,
  target: RunTarget,
  queued?: QueuedMessage | null,
): Promise<void> {
  const planChange = await changesLastPlan(db, conversationId, queued);
  const sent = await sendInTransaction(
    db,
    conversationId,
    {
      id: item.id,
      content: item.content,
      attachmentIds: item.attachmentIds ?? [],
      annotations: item.annotations ?? [],
      source: queuedSource(item),
      queuedPlanChange: planChange,
    },
    target,
  );
  if (item.sparkRuleCardId) await markRuleRetry(db, item.sparkRuleCardId, sent.run.id);
  if (item.origin === 'chat') await markChatAskDelivered(db, item.id, 'turn', sent.run.id);
}

export async function drainQueue(
  db: Db,
  conversationId: string,
  resolveTarget: ResolveTarget,
): Promise<DrainOutcome> {
  const target = await resolveTarget(conversationId);
  return withTransaction(db, async (client) => {
    const chat = await lockChat(client, conversationId);
    if (!chat) return 'empty';
    if (chat.archived) return 'archived';
    if (await activeTurn(client, conversationId)) return 'busy';
    await settleLeftoversOfStoppedRuns(client, conversationId);
    if (await chatSparkPaused(client, conversationId)) return 'held';
    const urgent = (await urgentLeftovers(client, conversationId))[0];
    if (urgent) {
      const source = (await isOpenChatAsk(client, urgent.id)) ? 'chat' : 'queue';
      const sent = await sendInTransaction(
        client,
        conversationId,
        {
          id: urgent.id,
          content: urgent.body,
          source,
          attachmentIds: urgent.attachmentIds ?? [],
          annotations: urgent.annotations ?? [],
        },
        target,
      );
      await markMessageSent(client, urgent.id, 'sent', urgent.id);
      if (source === 'chat') await markChatAskDelivered(client, urgent.id, 'turn', sent.run.id);
      return 'sent';
    }
    const flows = await lastTurnSucceeded(client, conversationId);
    const afterStop = flows ? null : await typedAfterStop(client, conversationId);
    if (!flows && !afterStop) return 'paused';
    const next = await takeQueued(client, conversationId, afterStop);
    if (!next) return 'empty';
    await sendQueued(client, conversationId, next, target, next);
    return 'sent';
  });
}

export interface SendNowRequest {
  id: string;
  content?: string;
  attachmentIds?: readonly string[] | undefined;
  annotations?: QueuedMessage['annotations'];
  origin?: QueuedMessage['origin'];
}

const STEER_REFUSALS: Record<NonNullable<QueuedMessage['origin']>, string> = {
  assistant: 'A message from Ask Spark starts when this chat is free.',
  pages: 'A question about your tabs starts when Ask Spark is free.',
  voice: 'A spoken message starts when this chat is free.',
  chat: 'A message from another chat starts when this chat is free.',
  workflow: 'A workflow’s report starts when this chat is free.',
};

async function turnToSteer(
  client: DbClient,
  conversationId: string,
  fromUser: boolean,
): Promise<string | null> {
  const running = await activeTurn(client, conversationId);
  if (running && fromUser && (await stopUsageWait(client, running))) return null;
  return running;
}

export async function relayWorkerMessage(
  db: Db,
  conversationId: string,
  runId: string,
  id: string,
  agentId: string,
  text: string,
) {
  return withTransaction(db, async (client) => {
    if (
      (await lockChat(client, conversationId))?.archived !== false ||
      (await activeTurn(client, conversationId)) !== runId
    )
      return false;
    const active = await client.query(
      "SELECT 1 FROM runs WHERE id=$1 AND status='running' AND cancel_requested_at IS NULL FOR UPDATE",
      [runId],
    );
    if (!active.rowCount) return false;
    const body = `Relay this user message immediately to your existing delegated worker with agent ID ${agentId} via collaboration.send_message (or send_input). If it has finished, use collaboration.followup_task on that same worker. Wait for its response and report it back here automatically. Do not answer on its behalf or create another worker. If you cannot reach this exact worker, say so.

${text}`;
    await assertMessageOwner(client, conversationId, id);
    if (
      (await alreadySent(client, id)) ||
      (await client.query('SELECT 1 FROM chat_queue WHERE id=$1', [id])).rowCount
    )
      return false;
    const stored = await insertMemberMessage(client, {
      id,
      conversationId,
      runId,
      body,
      urgency: 'now',
    });
    if (stored.runId !== runId || stored.body !== body) return false;
    await rememberRemoteMessage(client, id);
    return true;
  });
}

async function stoppedByUser(client: DbClient, runId: string): Promise<boolean> {
  const { rows } = await client.query<{ stopping: boolean }>(
    `SELECT cancel_requested_at IS NOT NULL AS stopping FROM runs WHERE id = $1 FOR KEY SHARE`,
    [runId],
  );
  if (!rows[0]?.stopping) return false;
  const interrupting = await client.query(
    `SELECT 1 FROM member_messages WHERE run_id = $1 AND status = 'interrupting' LIMIT 1`,
    [runId],
  );
  return interrupting.rowCount === 0;
}

async function waitsForNextTurn(
  client: DbClient,
  conversationId: string,
  request: SendNowRequest,
): Promise<boolean> {
  const { rows } = await client.query<{ content: string; typed: boolean }>(
    `SELECT q.content, (${TYPED_BY_USER}) AS typed FROM chat_queue q
     WHERE q.conversation_id = $1 AND q.id = $2 FOR UPDATE OF q`,
    [conversationId, request.id],
  );
  const queued = rows[0];
  const content = queued?.content ?? request.content;
  if (content === undefined || !(queued?.typed ?? !request.origin)) return false;
  const running = await activeTurn(client, conversationId);
  if (!running) return false;
  const command = startsWithCommand(content, await turnCommands(client, conversationId));
  const stopping = await stoppedByUser(client, running);
  if (!stopping && !(command && (await turnToSteer(client, conversationId, true)))) return false;
  if (!queued) {
    await addToQueue(client, conversationId, { ...request, content, fromCommand: command });
  }
  if (stopping) {
    await client.query('UPDATE chat_queue SET after_stop_of = $2 WHERE id = $1', [
      request.id,
      running,
    ]);
  }
  return true;
}

export async function sendNow(
  db: Db,
  conversationId: string,
  request: SendNowRequest,
  resolveTarget: ResolveTarget,
): Promise<SendNowOutcome | null> {
  const target = await resolveTarget(conversationId);
  return withTransaction(db, async (client) => {
    if (!(await lockConversation(client, conversationId))) return null;
    await assertMessageOwner(client, conversationId, request.id);
    if (await getMemberMessage(client, request.id)) return 'steering';
    if (await alreadySent(client, request.id)) return 'sent';
    if (await waitsForNextTurn(client, conversationId, request)) return 'queued';
    const queued = await takeQueued(client, conversationId, request.id);
    const content = queued?.content ?? request.content;
    if (content === undefined) return null;
    const attachmentIds = queued?.attachmentIds ?? request.attachmentIds;
    const annotations = queued?.annotations ?? request.annotations;
    await validateQueuedAttachments(client, conversationId, request.id, attachmentIds, annotations);
    const origin = queued?.origin ?? request.origin;
    const running = await turnToSteer(client, conversationId, !origin && !queued?.sparkRuleCardId);
    if (origin && running) throw new QueueError(409, STEER_REFUSALS[origin]);
    if (queued?.sparkRuleCardId && running) {
      throw new QueueError(409, 'A retry from a Spark rules card starts when this chat is free.');
    }
    if (!running) {
      await sendQueued(
        client,
        conversationId,
        {
          id: request.id,
          content,
          ...(queued?.sparkRuleCardId ? { sparkRuleCardId: queued.sparkRuleCardId } : {}),
          ...(origin ? { origin } : {}),
          attachmentIds: attachmentIds ? [...attachmentIds] : undefined,
          annotations,
        },
        target,
        queued,
      );
      return 'sent';
    }
    await insertMemberMessage(client, {
      id: request.id,
      conversationId,
      runId: running,
      body: content,
      urgency: 'now',
      attachmentIds,
      annotations,
    });
    await assertMessageOwner(client, conversationId, request.id);
    await reopenThread(client, conversationId);
    await rememberRemoteMessage(client, request.id);
    return 'steering';
  });
}

const LAST_TURN_FLOWS = `COALESCE((
  SELECT r.status FROM runs r WHERE r.conversation_id = q.conversation_id AND ${chatTurn('r')}
  ORDER BY r.created_at DESC LIMIT 1
), 'succeeded') = 'succeeded'`;

export async function waitingQueues(db: Queryable, limit = 20): Promise<string[]> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT c.conversation_id FROM (
       SELECT q.conversation_id, q.created_at FROM chat_queue q
       WHERE (${LAST_TURN_FLOWS}) OR (${TYPED_AFTER_STOP})
       UNION ALL
       SELECT m.conversation_id, m.created_at FROM member_messages m
       JOIN runs target ON target.id = m.run_id
       WHERE m.message_id IS NULL
         AND (m.status = 'interrupting'
           OR (m.status = 'queued' AND (m.urgency = 'now' OR target.parent_run_id IS NULL)))
         AND ${notFollowUp('target')}
     ) c
     JOIN conversations chat ON chat.id = c.conversation_id AND chat.archived_at IS NULL
     WHERE NOT ${sparkPausedForChat('c.conversation_id')}
     AND NOT EXISTS (
       SELECT 1 FROM runs r WHERE r.conversation_id = c.conversation_id
         AND ${chatTurn('r')} AND r.status IN ${ACTIVE}
     )
     GROUP BY c.conversation_id
     ORDER BY min(c.created_at)
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => row.conversation_id);
}

async function lastProvider(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ provider: string }>(
    `SELECT provider FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.provider ?? null;
}

export function chatTarget(db: Db): ResolveTarget {
  return async (conversationId) => {
    const { rows } = await db.query<{ workspace_id: string }>(
      'SELECT workspace_id FROM conversations WHERE id = $1',
      [conversationId],
    );
    const workspaceId = rows[0]?.workspace_id;
    if (!workspaceId) throw new BadRequestError('That chat does not exist.');
    try {
      return await resolveRunTarget({ db, workspaceId }, conversationId);
    } catch (error) {
      const provider = await lastProvider(db, conversationId);
      if (!(error instanceof BadRequestError) || !provider) throw error;
      return { provider };
    }
  };
}

export async function drainWaiting(db: Db, resolveTarget: ResolveTarget): Promise<number> {
  let sent = 0;
  for (const conversationId of await waitingQueues(db)) {
    const outcome = await drainQueue(db, conversationId, resolveTarget).catch((error: unknown) => {
      console.error(`Could not send the queued message for chat ${conversationId}`, error);
      return 'empty' as const;
    });
    if (outcome === 'sent') sent += 1;
  }
  return sent;
}

export async function resendMissed(
  db: Db,
  conversationId: string,
  id: string,
  resolveTarget: ResolveTarget,
): Promise<'sent' | 'queued' | null> {
  const target = await resolveTarget(conversationId);
  return withTransaction(db, async (client) => {
    if (!(await lockConversation(client, conversationId))) return null;
    const missed = await missedMessage(client, conversationId, id);
    if (!missed) return null;
    await removeMemberMessages(client, [id]);
    if (await activeTurn(client, conversationId)) {
      await addToQueue(client, conversationId, {
        id,
        content: missed.body,
        attachmentIds: missed.attachmentIds,
        annotations: missed.annotations,
      });
      return 'queued';
    }
    const item = {
      id,
      content: missed.body,
      attachmentIds: missed.attachmentIds,
      annotations: missed.annotations,
    };
    await sendQueued(client, conversationId, item, target);
    return 'sent';
  });
}
