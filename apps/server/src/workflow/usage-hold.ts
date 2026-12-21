import type { Db } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import { holdForUsageLimit, usageWaitOf } from '../persistence/usage-waits.ts';
import type { Append, TurnResult } from './agent-turn.ts';
import { closeMessage } from './execute-run.ts';
import { runEvents } from './run-events.ts';
import type { RunInput } from './run-input.ts';
import {
  usageWaitLine,
  usageWaitUntil,
  waitsOutUsageLimits,
  type UsageLimitStop,
} from './usage-wait.ts';

export interface RunHold {
  stop: UsageLimitStop;
  progressed: boolean;
}

async function untilFor(db: Db, runId: string, hold: RunHold): Promise<Date | null> {
  const waits = hold.progressed ? 0 : (await usageWaitOf(db, runId)).waits;
  return usageWaitUntil(hold.stop.resetsAt, waits, new Date());
}

async function hold(db: Db, lease: Lease, held: RunHold, until: Date): Promise<void> {
  const line = usageWaitLine(held.stop.agentName);
  await holdForUsageLimit(db, lease, {
    until,
    worked: held.stop.worked,
    progressed: held.progressed,
    notes: [runEvents.stepStarted(line), runEvents.stepFinished(line)],
  });
}

export async function holdUntilReset(db: Db, lease: Lease, held: RunHold): Promise<boolean> {
  const until = await untilFor(db, lease.runId, held);
  if (!until) return false;
  await hold(db, lease, held, until);
  return true;
}

export async function holdTurnOnUsageLimit(
  db: Db,
  lease: Lease,
  turn: { input: RunInput; reply: TurnResult; append: Append },
): Promise<boolean> {
  const { input, reply, append } = turn;
  const stop = reply.usageLimit;
  if (reply.outcome !== 'failed' || !stop || !waitsOutUsageLimits(input)) return false;
  const held = { stop, progressed: false };
  const until = await untilFor(db, lease.runId, held);
  if (!until) return false;
  await closeMessage(append, reply, true);
  await hold(db, lease, held, until);
  return true;
}
