import { SPARK_WRITTEN_MARK, type ChatAsk } from '@spark-outpost/contracts';
import type { EndedAsk } from '../persistence/chat-asks.ts';
import { chatTurn } from '../persistence/chat-turns.ts';
import { sendInTransaction } from '../persistence/conversations.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { PAUSED_BY_STOP } from '../persistence/queue-pause.ts';
import { chatSparkPaused } from '../persistence/spark-pause.ts';
import {
  countNudge,
  lockChat,
  markSparkNote,
  moveTaskToTurn,
  taskAskUnchanged,
  taskAskProgress,
  type TaskAskProgress,
} from '../persistence/task-asks.ts';
import type { ResolveTarget } from '../workflow/queue-drain.ts';
import { REPORT_SHAPE, replyStatesResult } from './report.ts';

export const RESULT_NUDGES_MAX = 2;

export const RESULT_NUDGE = `${SPARK_WRITTEN_MARK} Your task turn ended without its report, so Spark could not tell whether the task is done. Finish it now and change nothing else. ${REPORT_SHAPE}`;

export interface NudgeFacts {
  kind: ChatAsk['kind'];
  runStatus: EndedAsk['runStatus'];
  reply: string;
  progress: TaskAskProgress;
}

export function nudgeDue(facts: NudgeFacts): boolean {
  if (facts.kind !== 'task' || facts.runStatus !== 'succeeded') return false;
  if (facts.progress.stated !== null || facts.progress.nudges >= RESULT_NUDGES_MAX) return false;
  return !replyStatesResult(facts.reply);
}

export async function freeForNudge(db: Queryable, conversationId: string): Promise<boolean> {
  const { rows } = await db.query<{ archived: boolean; busy: boolean; waiting: boolean }>(
    `SELECT c.archived_at IS NOT NULL AS archived,
       EXISTS (SELECT 1 FROM runs WHERE conversation_id = c.id AND ${chatTurn()}
               AND status IN ('queued', 'running', 'awaiting_approval')) AS busy,
       EXISTS (SELECT 1 FROM chat_queue q
               WHERE q.conversation_id = c.id AND NOT ${PAUSED_BY_STOP}) AS waiting
     FROM conversations c WHERE c.id = $1`,
    [conversationId],
  );
  const chat = rows[0];
  if (!chat || chat.archived || chat.busy || chat.waiting) return false;
  return !(await chatSparkPaused(db, conversationId));
}

export async function nudgeForResult(
  db: Db,
  ended: EndedAsk,
  resolveTarget: ResolveTarget,
): Promise<boolean> {
  const { ask } = ended;
  if (ask.runId === null) return false;
  const progress = await taskAskProgress(db, ask.id);
  const facts = { kind: ask.kind, runStatus: ended.runStatus, reply: ended.finalReply, progress };
  if (!nudgeDue(facts)) return false;
  const target = await resolveTarget(ask.to.id);
  const read = { runId: ask.runId, nudges: progress.nudges };
  return withTransaction(db, async (client) => {
    await lockChat(client, ask.to.id);
    if (!(await taskAskUnchanged(client, ask.id, read))) return true;
    if (!(await freeForNudge(client, ask.to.id))) return false;
    if (!(await countNudge(client, ask.id, read))) return true;
    const sent = await sendInTransaction(
      client,
      ask.to.id,
      { id: newId(), content: RESULT_NUDGE, source: 'chat', attachmentIds: [], annotations: [] },
      target,
    );
    await markSparkNote(client, sent.run.id);
    await moveTaskToTurn(client, ask.id, sent.run.id);
    return true;
  });
}
