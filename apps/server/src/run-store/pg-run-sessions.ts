import { insertCompaction, settleTokensAfter } from '../persistence/compactions.ts';
import type { Db } from '../persistence/db.ts';
import {
  closeProviderSession,
  finishProviderSession,
  forgetSessionPrompt,
  recordReportedCost,
  startProviderSession,
  type SessionStart,
} from '../persistence/provider-sessions.ts';
import { recordSessionCommands } from '../persistence/session-commands.ts';
import { insertSessionEvent, recordAppliedSettings } from '../persistence/session-events.ts';
import type { NewCompaction } from '../persistence/compactions.ts';
import { planTurnSession } from '../workflow/session-plan.ts';
import type { RunSessions } from './run-sessions.ts';

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === UNIQUE_VIOLATION;
}

async function startSession(
  db: Db,
  start: SessionStart,
): Promise<{ rowId: string | null } | 'taken'> {
  try {
    return { rowId: await startProviderSession(db, start) };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return 'taken';
  }
}

async function settleContext(
  db: Db,
  ownerRunId: string,
  sessionRowId: string | null,
  used: number,
  compaction: NewCompaction | null,
): Promise<void> {
  await settleTokensAfter(db, ownerRunId, sessionRowId, used);
  if (compaction) await insertCompaction(db, compaction);
}

export function pgRunSessions(db: Db): RunSessions {
  return {
    planSession: (input, idleMs, now) => planTurnSession(db, input, idleMs, now),
    startSession: (start) => startSession(db, start),
    recordSessionEvent: (event) => insertSessionEvent(db, event),
    recordReportedCost: (rowId, costUsd) => recordReportedCost(db, rowId, costUsd),
    recordAppliedSettings: (rowId, applied) => recordAppliedSettings(db, rowId, applied),
    recordSessionCommands: (rowId, commands) => recordSessionCommands(db, rowId, commands),
    forgetPrompt: (rowId) => forgetSessionPrompt(db, rowId),
    settleContext: (ownerRunId, sessionRowId, used, compaction) =>
      settleContext(db, ownerRunId, sessionRowId, used, compaction),
    finishSession: (rowId, finish) => finishProviderSession(db, rowId, finish),
    closeSession: (rowId, reason) => closeProviderSession(db, rowId, reason),
  };
}
