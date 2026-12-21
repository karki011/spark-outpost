import { removeChat } from '../../crew-flows/test-run.ts';
import type { Db } from '../../persistence/db.ts';
import {
  chatOfRound,
  holdUnsentFix,
  openRoundsOf,
  settleRound,
} from '../../persistence/thread-checks.ts';
import { ThreadError } from '../../persistence/threads.ts';

export const SKIPPED_BY_YOU = 'Skipped by you';
export const NOT_CHECKING = 'This thread is not being checked.';

async function endRound(db: Db, workspaceId: string, roundId: string, reason: string) {
  const ended = await settleRound(db, roundId, {
    state: 'skipped',
    findings: [],
    reason,
    tokens: null,
    costUsd: null,
  });
  if (!ended) return false;
  const chatId = await chatOfRound(db, roundId);
  if (chatId) {
    await removeChat({ db, workspaceId }, chatId).catch((error: unknown) => {
      console.error('A thread check chat was not removed', error);
    });
  }
  return true;
}

export async function endOpenChecks(
  db: Db,
  workspaceId: string,
  threadId: string,
  reason: string,
): Promise<boolean> {
  let ended = false;
  for (const round of await openRoundsOf(db, threadId)) {
    if (await endRound(db, workspaceId, round.id, reason)) ended = true;
  }
  const fixHeld = await holdUnsentFix(db, threadId, reason);
  return ended || fixHeld;
}

export async function skipCheck(db: Db, workspaceId: string, threadId: string): Promise<void> {
  if (!(await endOpenChecks(db, workspaceId, threadId, SKIPPED_BY_YOU))) {
    throw new ThreadError(NOT_CHECKING);
  }
}
