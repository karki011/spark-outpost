import {
  parseChatReference,
  SETTLE_REASON_MAX,
  type SettleThreadAction,
  type StopThreadAction,
} from '@spark-outpost/contracts';
import { redactText, storableText } from '../../audit/redact.ts';
import { threadRow } from '../../persistence/threads.ts';
import { agentSettleRefusal, alreadySettled } from '../../threads/settle.ts';
import { NOT_THIS_CHATS_THREAD } from '../../threads/start.ts';
import { deviceRefusal } from '../actions/ask-spark-limits.ts';
import { actionRun, auditAction, proposeAction } from '../actions/confirm.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';
import { parentOf } from './threads-tool.ts';

export const STOP_ONLY_OWN_THREADS = `${NOT_THIS_CHATS_THREAD} A chat can stop only its own threads.`;
export const SETTLE_ONLY_OWN_THREADS = `${NOT_THIS_CHATS_THREAD} A chat can settle only its own threads.`;
export const SETTLE_NOT_HERE =
  'Only a chat in a camp settles its own threads, in its own turn or one that a report or reply from its thread started. Tell the user, who can settle it.';
export const ASK_SPARK_NEVER_SETTLES =
  'Ask Spark does not settle threads. The user can settle it from the thread’s title or the Threads tab.';

const NO_CHAT = 'Pass the thread’s id or chat link from spark_chats.';

async function ownThread(context: SparkToolContext, parentId: string, threadChatId: string) {
  const { rows } = await context.deps.db.query<{ title: string; parent_title: string }>(
    `SELECT c.title, parent.title AS parent_title
     FROM threads s
     JOIN conversations c ON c.id = s.conversation_id
     JOIN conversations parent ON parent.id = s.parent_conversation_id
     WHERE s.conversation_id = $1 AND s.parent_conversation_id = $2 AND c.workspace_id = $3`,
    [threadChatId, parentId, context.scope.workspaceId],
  );
  return rows[0] ?? null;
}

async function namedThread(
  context: SparkToolContext,
  reference: string | undefined,
  notOwn: string,
) {
  const { conversationId } = context.scope;
  const threadChatId = reference ? parseChatReference(reference) : null;
  if (!conversationId || !threadChatId) throw new SparkToolError(NO_CHAT);
  const found = await ownThread(context, conversationId, threadChatId);
  if (!found) throw new SparkToolError(notOwn);
  return {
    parent: { id: conversationId, title: found.parent_title },
    thread: { id: threadChatId, title: found.title },
  };
}

async function propose(context: SparkToolContext, action: StopThreadAction | SettleThreadAction) {
  const run = actionRun(context.scope);
  const refusal = await deviceRefusal(
    context.deps.db,
    context.scope.workspaceId,
    run.runId,
    action,
  );
  if (refusal) {
    auditAction(run, action, { outcome: 'refused', reason: refusal });
    throw new SparkToolError(refusal);
  }
  return proposeAction(context, action, { sendsTo: null });
}

export async function stopThread(context: SparkToolContext, reference: string | undefined) {
  const chats = await namedThread(context, reference, STOP_ONLY_OWN_THREADS);
  return propose(context, { action: 'stop_thread', ...chats });
}

export async function settleThreadFromChat(
  context: SparkToolContext,
  reference: string | undefined,
  why: string,
) {
  await parentOf(context, SETTLE_NOT_HERE);
  const chats = await namedThread(context, reference, SETTLE_ONLY_OWN_THREADS);
  const { title } = chats.thread;
  const row = await threadRow(context.deps.db, chats.thread.id);
  if (!row) throw new SparkToolError(SETTLE_ONLY_OWN_THREADS);
  const refusal = row.settled ? alreadySettled(title) : agentSettleRefusal(title, row.status);
  if (refusal) throw new SparkToolError(refusal);
  const reason = storableText(redactText(why)).trim().slice(0, SETTLE_REASON_MAX);
  return propose(context, { action: 'settle_thread', ...chats, reason });
}
