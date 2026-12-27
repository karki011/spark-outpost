import type {
  SettleThreadAction,
  StartThreadsAction,
  StopThreadAction,
} from '@spark-outpost/contracts';
import { providerConsent } from '../../persistence/provider-delegation.ts';
import { delegationPairs } from '@spark-outpost/contracts';
import { insertFinishedRunEntries } from '../../persistence/audit-log.ts';
import { NOT_THIS_CHATS_THREAD, startedMessage, type StartedBy } from '../../threads/start.ts';
import { startThreadsWithSuggestions } from '../../threads/suggestions.ts';
import { stopRun } from '../../workflow/stop-run.ts';
import type { SparkToolContext } from '../tool.ts';
import type { Performed } from './performed.ts';
import { CHECK_STOPPED } from '../../threads/checks/settle.ts';
import { endOpenChecks } from '../../threads/checks/skip.ts';
import { settleByAgent } from '../../threads/settle.ts';
import { chatTurn } from '../../persistence/chat-turns.ts';

export async function performStartThreads(
  { deps, scope }: SparkToolContext,
  action: StartThreadsAction,
  startedBy: StartedBy,
  approvalId: string | null,
): Promise<Performed> {
  const disabled = await deps.db.query(
    'SELECT 1 FROM profiles WHERE workspace_id=$1 AND NOT chat_delegation',
    [scope.workspaceId],
  );
  if (disabled.rowCount) throw new Error('Agent delegation is off in Chat settings.');
  if (
    startedBy === 'agent' &&
    !(await providerConsent(deps.db, scope.workspaceId, delegationPairs(action)))
  )
    throw new Error('Cross-provider permission changed. Propose the threads again.');
  const started = await startThreadsWithSuggestions(
    { db: deps.db, workspaceId: scope.workspaceId },
    { action, approvalId, runId: scope.runId, startedBy },
  );
  return {
    message: startedMessage(started),
    url: null,
    output: {
      threads: started.threads.map(({ id, title, held, delivered }) => ({
        id,
        title,
        status: held ? 'held' : 'working',
        ...(delivered ? { delivered } : {}),
      })),
      notStarted: started.notStarted,
    },
  };
}

async function activeTurn(context: SparkToolContext, action: StopThreadAction) {
  const { rows } = await context.deps.db.query<{ run_id: string | null }>(
    `SELECT (SELECT r.id FROM runs r
             WHERE r.conversation_id = s.conversation_id AND ${chatTurn('r')}
               AND r.status IN ('queued', 'running', 'awaiting_approval')
             ORDER BY r.created_at DESC LIMIT 1) AS run_id
     FROM threads s WHERE s.conversation_id = $1 AND s.parent_conversation_id = $2`,
    [action.thread.id, action.parent.id],
  );
  if (!rows[0]) throw new Error(NOT_THIS_CHATS_THREAD);
  return rows[0].run_id;
}

async function stopCheck(context: SparkToolContext, action: StopThreadAction): Promise<Performed> {
  const { db } = context.deps;
  const { workspaceId } = context.scope;
  if (await endOpenChecks(db, workspaceId, action.thread.id, CHECK_STOPPED)) {
    return { message: `Stopped the check of “${action.thread.title}”.`, url: null };
  }
  return { message: `Nothing was running in “${action.thread.title}”.`, url: null };
}

export async function performSettleThread(
  { deps, scope }: SparkToolContext,
  action: SettleThreadAction,
  approvalId: string | null,
): Promise<Performed> {
  await settleByAgent(
    { db: deps.db, workspaceId: scope.workspaceId },
    {
      parentId: action.parent.id,
      threadId: action.thread.id,
      title: action.thread.title,
      reason: action.reason,
      approvalId,
    },
  );
  return { message: `Settled “${action.thread.title}”`, url: null };
}

export async function performStopThread(
  context: SparkToolContext,
  action: StopThreadAction,
): Promise<Performed> {
  const { db } = context.deps;
  const runId = await activeTurn(context, action);
  if (!runId) return stopCheck(context, action);
  await endOpenChecks(db, context.scope.workspaceId, action.thread.id, CHECK_STOPPED).catch(
    (error: unknown) => console.error('A thread check was not stopped', error),
  );
  await stopRun(db, runId);
  const payload = { event: 'turn_stopped', thread: action.thread, by: action.parent };
  await insertFinishedRunEntries(db, runId, [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'notification',
      method: 'spark/thread',
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ]).catch(() => undefined);
  return {
    message: `Stopped “${action.thread.title}”.`,
    url: null,
    output: { conversationId: action.thread.id, runId },
  };
}
