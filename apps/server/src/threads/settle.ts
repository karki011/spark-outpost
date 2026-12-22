import {
  AGENT_SETTLES,
  THREAD_STATUS_WORDS,
  type SettleThreadResponse,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { insertFinishedRunEntries } from '../persistence/audit-log.ts';
import type { Db } from '../persistence/db.ts';
import {
  reopenThread,
  settledThreadTurns,
  settleThread,
  type SettleRequest,
} from '../persistence/thread-settle.ts';
import { ThreadError, threadRow } from '../persistence/threads.ts';
import { stopRun } from '../workflow/stop-run.ts';
import { CHECK_NO_LONGER_NEEDED } from './checks/settle.ts';
import { endOpenChecks } from './checks/skip.ts';
import { errorName } from './deliver-ask.ts';
import { NOT_THIS_CHATS_THREAD, threadAuditEntry } from './start.ts';

export const NOT_A_THREAD = 'That chat is not a thread.';

export interface SettleDeps {
  db: Db;
  workspaceId: string;
  nativeTerminals?: { stopRun(runId: string): Promise<boolean> } | undefined;
}

export interface AgentSettle {
  parentId: string;
  threadId: string;
  title: string;
  reason: string;
  approvalId: string | null;
}

type SettledBy = SettleRequest['by'];

export function agentSettleRefusal(title: string, status: ThreadStatus): string | null {
  if (AGENT_SETTLES.includes(status)) return null;
  return `“${title}” is ${THREAD_STATUS_WORDS[status]}, so only the user can settle it.`;
}

export function alreadySettled(title: string): string {
  return `“${title}” is already settled.`;
}

async function attempt(failure: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`${failure} (${errorName(error)}).`);
  }
}

async function stopTurn({ db, nativeTerminals }: SettleDeps, runId: string): Promise<void> {
  await stopRun(db, runId);
  if (await nativeTerminals?.stopRun(runId)) await stopRun(db, runId);
}

interface AuditFacts {
  run_id: string | null;
  title: string;
  parent_id: string | null;
  parent_title: string;
}

async function auditThread(
  db: Db,
  threadId: string,
  event: 'thread_settled' | 'thread_reopened',
  by: SettledBy,
): Promise<void> {
  const { rows } = await db.query<AuditFacts>(
    `SELECT c.title, s.parent_conversation_id AS parent_id,
       COALESCE(parent.title, s.parent_title) AS parent_title,
       (SELECT r.id FROM runs r
        WHERE r.conversation_id IN (s.conversation_id, s.parent_conversation_id)
          AND r.parent_run_id IS NULL
        ORDER BY (r.conversation_id = s.conversation_id) DESC, r.created_at DESC, r.id DESC
        LIMIT 1) AS run_id
     FROM threads s
     JOIN conversations c ON c.id = s.conversation_id
     LEFT JOIN conversations parent ON parent.id = s.parent_conversation_id
     WHERE s.conversation_id = $1`,
    [threadId],
  );
  const facts = rows[0];
  if (!facts?.run_id) return;
  await insertFinishedRunEntries(db, facts.run_id, [
    threadAuditEntry({
      event,
      parent: { id: facts.parent_id, title: facts.parent_title },
      thread: { id: threadId, title: facts.title },
      by,
    }),
  ]);
}

async function afterSettling(
  deps: SettleDeps,
  threadId: string,
  stopRunIds: readonly string[],
  by: SettledBy,
): Promise<void> {
  for (const runId of stopRunIds) {
    await attempt('The turn of a settled thread was not stopped', () => stopTurn(deps, runId));
  }
  await attempt('The check of a settled thread was not ended', () =>
    endOpenChecks(deps.db, deps.workspaceId, threadId, CHECK_NO_LONGER_NEEDED),
  );
  await attempt('A settled thread was not audited', () =>
    auditThread(deps.db, threadId, 'thread_settled', by),
  );
}

async function currentRow(db: Db, threadId: string): Promise<SettleThreadResponse> {
  const thread = await threadRow(db, threadId);
  if (!thread) throw new ThreadError(NOT_A_THREAD);
  const { rows } = await db.query<{ parent_id: string | null }>(
    'SELECT parent_conversation_id AS parent_id FROM threads WHERE conversation_id = $1',
    [threadId],
  );
  return { parentId: rows[0]?.parent_id ?? null, thread };
}

export async function settleByUser(
  deps: SettleDeps,
  threadId: string,
): Promise<SettleThreadResponse> {
  const outcome = await settleThread(deps.db, {
    threadId,
    by: 'user',
    reason: null,
    approvalId: null,
  });
  if (outcome.kind === 'missing') throw new ThreadError(NOT_A_THREAD);
  if (outcome.kind === 'settled') {
    await afterSettling(deps, threadId, outcome.stopRunIds, 'user');
  }
  return currentRow(deps.db, threadId);
}

export async function settleByAgent(deps: SettleDeps, request: AgentSettle): Promise<void> {
  const { threadId, parentId, title, reason, approvalId } = request;
  const outcome = await settleThread(deps.db, {
    threadId,
    by: 'agent',
    reason,
    approvalId,
    only: { parentId, statuses: AGENT_SETTLES },
  });
  if (outcome.kind === 'missing') throw new ThreadError(NOT_THIS_CHATS_THREAD);
  if (outcome.kind === 'already') throw new ThreadError(alreadySettled(title));
  if (outcome.kind === 'refused') {
    throw new ThreadError(agentSettleRefusal(title, outcome.status) ?? NOT_A_THREAD);
  }
  await afterSettling(deps, threadId, outcome.stopRunIds, 'agent');
}

export async function reopenByUser(
  deps: SettleDeps,
  threadId: string,
): Promise<SettleThreadResponse> {
  if (await reopenThread(deps.db, threadId)) {
    await attempt('A reopened thread was not audited', () =>
      auditThread(deps.db, threadId, 'thread_reopened', 'user'),
    );
  }
  return currentRow(deps.db, threadId);
}

export async function stopSettledTurns(db: Db): Promise<number> {
  let stopped = 0;
  for (const runId of await settledThreadTurns(db)) {
    await attempt('The turn of a settled thread was not stopped', async () => {
      if (await stopRun(db, runId)) stopped += 1;
    });
  }
  return stopped;
}
