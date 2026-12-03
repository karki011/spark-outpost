import type { HostedCardAnswer } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { decideApproval, getApproval } from '../persistence/approvals.ts';
import { stopRun } from '../workflow/stop-run.ts';
import { SparkRunNotFoundError } from '../spark-run/listed-chat.ts';
import {
  HostedRunConflictError,
  HostedRunForbiddenError,
  type ChatAccess,
  type RunActor,
} from './run-access.ts';
import { auditHosted } from './run-audit.ts';
import { answerableCard, CARD_STAYS } from './run-view.ts';

const ACTIVE = ['queued', 'running', 'awaiting_approval'];
const ANSWER_KIND = { allow: 'allow_once', deny: 'reject_once' } as const;

export async function stopHostedRun(
  db: Db,
  chat: ChatAccess,
  actor: RunActor,
): Promise<'stopped' | 'stopping'> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
       AND status = ANY($2::text[]) ORDER BY created_at`,
    [chat.id, ACTIVE],
  );
  if (rows.length === 0) throw new HostedRunConflictError('Nothing is running in this run.');
  let outcome: 'stopped' | 'stopping' = 'stopped';
  for (const { id } of rows) {
    const stopped = await stopRun(db, id);
    if (stopped?.outcome === 'stopping') outcome = 'stopping';
    await auditHosted(db, id, actor, { action: 'hosted_stop' });
  }
  return outcome;
}

async function cardOfChat(db: Db, chat: ChatAccess, cardId: string) {
  const approval = await getApproval(db, cardId);
  if (!approval) throw new SparkRunNotFoundError('Card not found.');
  const { rows } = await db.query<{ conversation_id: string }>(
    'SELECT conversation_id FROM runs WHERE id = $1',
    [approval.runId],
  );
  if (rows[0]?.conversation_id !== chat.id) throw new SparkRunNotFoundError('Card not found.');
  return approval;
}

export async function answerHostedCard(
  db: Db,
  workspaceId: string,
  chat: ChatAccess,
  actor: RunActor,
  cardId: string,
  { answer }: HostedCardAnswer,
): Promise<void> {
  const approval = await cardOfChat(db, chat, cardId);
  if (approval.status !== 'pending') {
    throw new HostedRunConflictError('This card was already answered.');
  }
  if (!answerableCard(approval, chat)) throw new HostedRunForbiddenError(CARD_STAYS);
  const option = approval.options.find((candidate) => candidate.kind === ANSWER_KIND[answer]);
  if (!option) throw new HostedRunForbiddenError(CARD_STAYS);
  await decideApproval(db, workspaceId, cardId, { optionId: option.optionId, scope: 'once' });
  await auditHosted(db, approval.runId, actor, {
    action: 'hosted_card',
    approvalId: cardId,
    answer,
  });
}
