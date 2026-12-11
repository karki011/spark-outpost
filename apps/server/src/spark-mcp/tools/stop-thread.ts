import { parseChatReference, type StopThreadAction } from '@spark-outpost/contracts';
import { NOT_THIS_CHATS_THREAD } from '../../threads/start.ts';
import { deviceRefusal } from '../actions/ask-spark-limits.ts';
import { actionRun, auditAction, proposeAction } from '../actions/confirm.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';

export const STOP_ONLY_OWN_THREADS = `${NOT_THIS_CHATS_THREAD} A chat can stop only its own threads.`;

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

export async function stopThread(context: SparkToolContext, reference: string | undefined) {
  const { conversationId, workspaceId } = context.scope;
  const threadChatId = reference ? parseChatReference(reference) : null;
  if (!conversationId || !threadChatId) throw new SparkToolError(NO_CHAT);
  const found = await ownThread(context, conversationId, threadChatId);
  if (!found) throw new SparkToolError(STOP_ONLY_OWN_THREADS);
  const action: StopThreadAction = {
    action: 'stop_thread',
    parent: { id: conversationId, title: found.parent_title },
    thread: { id: threadChatId, title: found.title },
  };
  const run = actionRun(context.scope);
  const refusal = await deviceRefusal(context.deps.db, workspaceId, run.runId, action);
  if (refusal) {
    auditAction(run, action, { outcome: 'refused', reason: refusal });
    throw new SparkToolError(refusal);
  }
  return proposeAction(context, action, { sendsTo: null });
}
