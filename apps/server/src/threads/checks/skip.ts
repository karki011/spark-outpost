import { removeChat } from '../../crew-flows/test-run.ts';
import type { Db } from '../../persistence/db.ts';
import { openRoundsOf, settleRound } from '../../persistence/thread-checks.ts';
import { ThreadError } from '../../persistence/threads.ts';

export const SKIPPED_BY_YOU = 'Skipped by you';
export const NOT_CHECKING = 'This thread is not being checked.';

export async function skipCheck(db: Db, workspaceId: string, threadId: string): Promise<void> {
  const rounds = await openRoundsOf(db, threadId);
  if (rounds.length === 0) throw new ThreadError(NOT_CHECKING);
  for (const round of rounds) {
    const skipped = await settleRound(db, round.id, {
      state: 'skipped',
      findings: [],
      reason: SKIPPED_BY_YOU,
      tokens: null,
      costUsd: null,
    });
    if (skipped && round.chatId) await removeChat({ db, workspaceId }, round.chatId);
  }
}
