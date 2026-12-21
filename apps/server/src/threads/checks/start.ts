import { PERMISSION_ASK, TEST_RUN_CHAT_KIND, type CheckReviewer } from '@spark-outpost/contracts';
import { removeChat } from '../../crew-flows/test-run.ts';
import { createCopy } from '../../orchestration/chat-place.ts';
import { createConversation, sendInTransaction } from '../../persistence/conversations.ts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import {
  claimRound,
  markRoundRunning,
  settleRound,
  type RoundName,
} from '../../persistence/thread-checks.ts';

export const CHECK_BRANCH_PREFIX = 'spark/thread-check-';
export const COULD_NOT_START = 'The check could not start';

export interface RoundStart {
  workspaceId: string;
  threadId: string;
  threadTitle: string;
  taskAskId: string;
  round: RoundName;
  reviewer: CheckReviewer;
  projectId: string;
  root: string;
  snapshot: string;
  base: string;
  prompt: string;
}

async function hiddenChat(db: Db, start: RoundStart, chatId: string): Promise<void> {
  await withTransaction(db, async (client) => {
    await createConversation(client, start.workspaceId, chatId, {
      title: `Check: ${start.threadTitle}`.slice(0, 100),
      projectIds: [start.projectId],
    });
    await client.query('UPDATE conversations SET kind = $2 WHERE id = $1', [
      chatId,
      TEST_RUN_CHAT_KIND,
    ]);
  });
}

async function snapshotCopy(db: Db, start: RoundStart, chatId: string): Promise<void> {
  await createCopy(
    { db, branchPrefix: 'spark' },
    { conversationId: chatId, projectId: start.projectId, root: start.root },
    {
      source: { kind: 'new', branch: `${CHECK_BRANCH_PREFIX}${chatId}`, from: start.snapshot },
      owned: true,
      baseBranch: null,
      baseRef: null,
    },
  );
}

async function markReview(client: Queryable, runId: string): Promise<void> {
  await client.query(
    `UPDATE runs SET route = COALESCE(route, '{}'::jsonb)
       || jsonb_build_object('spark', COALESCE(route->'spark', '{}'::jsonb) || '{"review": true}')
     WHERE id = $1`,
    [runId],
  );
}

async function sendReview(db: Db, start: RoundStart, roundId: string, chatId: string) {
  await withTransaction(db, async (client) => {
    const sent = await sendInTransaction(
      client,
      chatId,
      { id: newId(), content: start.prompt, source: 'chat', attachmentIds: [], annotations: [] },
      {
        provider: start.reviewer.provider,
        model: start.reviewer.model,
        permission: PERMISSION_ASK,
      },
    );
    await markReview(client, sent.run.id);
    if (!(await markRoundRunning(client, roundId, { runId: sent.run.id, chatId }))) {
      throw new Error('The check was settled before its run started.');
    }
  });
}

export async function startRound(db: Db, start: RoundStart): Promise<void> {
  const roundId = newId();
  const claimed = await claimRound(db, {
    id: roundId,
    workspaceId: start.workspaceId,
    conversationId: start.threadId,
    taskAskId: start.taskAskId,
    round: start.round,
    reviewer: start.reviewer,
    snapshotRef: start.snapshot,
    base: start.base,
  });
  if (!claimed) return;
  const chatId = newId();
  try {
    await hiddenChat(db, start, chatId);
    await snapshotCopy(db, start, chatId);
    await sendReview(db, start, roundId, chatId);
  } catch (error) {
    console.error('A thread check could not start', error);
    await settleRound(db, roundId, {
      state: 'failed',
      findings: [],
      reason: COULD_NOT_START,
      tokens: null,
      costUsd: null,
    });
    await removeChat({ db, workspaceId: start.workspaceId }, chatId).catch(() => undefined);
  }
}

export async function skipRound(
  db: Db,
  round: Omit<RoundStart, 'prompt' | 'root' | 'projectId' | 'snapshot' | 'base' | 'reviewer'> & {
    reviewer: CheckReviewer | null;
  },
  reason: string,
): Promise<void> {
  const id = newId();
  const claimed = await claimRound(db, {
    id,
    workspaceId: round.workspaceId,
    conversationId: round.threadId,
    taskAskId: round.taskAskId,
    round: round.round,
    reviewer: round.reviewer,
    snapshotRef: null,
    base: null,
  });
  if (!claimed) return;
  await settleRound(db, id, {
    state: 'skipped',
    findings: [],
    reason,
    tokens: null,
    costUsd: null,
  });
}
