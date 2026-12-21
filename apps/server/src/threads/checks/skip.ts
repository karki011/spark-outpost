import { removeChat } from '../../crew-flows/test-run.ts';
import type { Db } from '../../persistence/db.ts';
import { holdUnsentFix, openRoundsOf, settleRound } from '../../persistence/thread-checks.ts';
import { ThreadError } from '../../persistence/threads.ts';

export const SKIPPED_BY_YOU = 'Skipped by you';
export const NOT_CHECKING = 'This thread is not being checked.';

export async function endOpenChecks(
  db: Db,
  workspaceId: string,
  threadId: string,
  reason: string,
): Promise<boolean> {
  const rounds = await openRoundsOf(db, threadId);
  for (const round of rounds) {
    const ended = await settleRound(db, round.id, {
      state: 'skipped',
      findings: [],
      reason,
      tokens: null,
      costUsd: null,
    });
    if (ended && round.chatId) await removeChat({ db, workspaceId }, round.chatId);
  }
  const fixHeld = await holdUnsentFix(db, threadId, reason);
  return rounds.length > 0 || fixHeld;
}

export async function skipCheck(db: Db, workspaceId: string, threadId: string): Promise<void> {
  if (!(await endOpenChecks(db, workspaceId, threadId, SKIPPED_BY_YOU))) {
    throw new ThreadError(NOT_CHECKING);
  }
}
