import type { Lease } from '../persistence/jobs.ts';
import type { RunTurnRecords } from '../run-store/run-turn-records.ts';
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

type HoldStore = Pick<RunTurnRecords, 'usageWait' | 'holdForUsageLimit'>;

export interface RunHold {
  stop: UsageLimitStop;
  progressed: boolean;
}

async function untilFor(store: HoldStore, runId: string, hold: RunHold): Promise<Date | null> {
  const waits = hold.progressed ? 0 : (await store.usageWait(runId)).waits;
  return usageWaitUntil(hold.stop.resetsAt, waits, new Date());
}

async function hold(
  store: HoldStore,
  lease: Lease,
  held: RunHold & { prompt: string | null },
  until: Date,
): Promise<void> {
  const line = usageWaitLine(held.stop.agentName);
  await store.holdForUsageLimit(lease, {
    until,
    worked: held.stop.worked,
    progressed: held.progressed,
    prompt: held.prompt,
    notes: [runEvents.stepStarted(line), runEvents.stepFinished(line)],
  });
}

export async function holdUntilReset(
  store: HoldStore,
  lease: Lease,
  held: RunHold,
): Promise<boolean> {
  const until = await untilFor(store, lease.runId, held);
  if (!until) return false;
  await hold(store, lease, { ...held, prompt: null }, until);
  return true;
}

export async function holdTurnOnUsageLimit(
  store: HoldStore,
  lease: Lease,
  turn: { input: RunInput; prompt: string; reply: TurnResult; append: Append },
): Promise<boolean> {
  const { input, prompt, reply, append } = turn;
  const stop = reply.usageLimit;
  if (reply.outcome !== 'failed' || !stop || !waitsOutUsageLimits(input)) return false;
  const held = { stop, progressed: false };
  const until = await untilFor(store, lease.runId, held);
  if (!until) return false;
  await closeMessage(append, reply, false);
  await hold(store, lease, { ...held, prompt }, until);
  return true;
}
