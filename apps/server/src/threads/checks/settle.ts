import { removeChat } from '../../crew-flows/test-run.ts';
import type { Db } from '../../persistence/db.ts';
import {
  endedRounds,
  strayCheckChats,
  settleRound,
  usageOfChat,
  type RoundSettlement,
  type RunningRound,
} from '../../persistence/thread-checks.ts';
import { CHECK_INTERRUPTED } from './step.ts';
import { reviewOutcome } from './prompt.ts';
import { CHECK_BRANCH_PREFIX } from '../../crew-flows/test-run.ts';

export const CHECK_STOPPED = 'The check was stopped';
export const CHECK_NO_LONGER_NEEDED = 'The thread no longer waits for this check';

function outcomeOf(round: RunningRound): Pick<RoundSettlement, 'state' | 'findings' | 'reason'> {
  if (!round.taskWaiting) return { state: 'skipped', findings: [], reason: CHECK_NO_LONGER_NEEDED };
  if (round.runStatus === 'cancelled')
    return { state: 'failed', findings: [], reason: CHECK_STOPPED };
  if (round.runStatus !== 'succeeded') {
    return { state: 'failed', findings: [], reason: CHECK_INTERRUPTED };
  }
  const outcome = reviewOutcome(round.reply);
  if (!outcome.done) return { state: 'failed', findings: [], reason: outcome.reason };
  return { state: 'done', findings: outcome.findings, reason: null };
}

async function workspaceOfChat(db: Db, chatId: string): Promise<string | null> {
  const { rows } = await db.query<{ workspace_id: string }>(
    'SELECT workspace_id FROM conversations WHERE id = $1',
    [chatId],
  );
  return rows[0]?.workspace_id ?? null;
}

async function settleOne(db: Db, round: RunningRound): Promise<void> {
  const usage = await usageOfChat(db, round.chatId);
  const settled = await settleRound(db, round.id, { ...outcomeOf(round), ...usage });
  if (!settled || !round.chatId) return;
  const workspaceId = await workspaceOfChat(db, round.chatId);
  if (workspaceId) await removeChat({ db, workspaceId }, round.chatId);
}

export async function settleEndedRounds(db: Db): Promise<void> {
  for (const round of await endedRounds(db)) {
    await settleOne(db, round).catch((error: unknown) => {
      console.error('A thread check was not settled', error);
    });
  }
}

export async function removeStrayCheckChats(db: Db): Promise<void> {
  for (const chat of await strayCheckChats(db, CHECK_BRANCH_PREFIX)) {
    await removeChat({ db, workspaceId: chat.workspaceId }, chat.id).catch((error: unknown) => {
      console.error('A thread check chat was not removed', error);
    });
  }
}
