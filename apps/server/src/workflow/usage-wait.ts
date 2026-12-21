import type { UsageWait } from '../persistence/usage-waits.ts';
import type { RunInput } from './run-input.ts';

const USAGE_WAITS_IN_A_ROW = 3;
export const UNKNOWN_RESET_WAIT_MS = 15 * 60 * 1000;

export const USAGE_RESUME_NOTE =
  'Your usage limit has reset. Your last attempt at this stopped when the limit was reached: continue where you stopped. Your edits so far are still in place, so check them instead of redoing that work.';

export interface UsageLimitStop {
  agentName: string;
  resetsAt: string | null;
  worked: boolean;
}

type WaitCandidate = Pick<RunInput, 'parentRunId' | 'assistant' | 'workflowLane' | 'chatAsk'>;

export function waitsOutUsageLimits(input: WaitCandidate): boolean {
  if (input.parentRunId !== null || input.assistant === true) return false;
  return input.workflowLane === true || input.chatAsk?.kind === 'task';
}

export function usageWaitUntil(
  resetsAt: string | null,
  waitsSoFar: number,
  now: Date,
): Date | null {
  if (waitsSoFar >= USAGE_WAITS_IN_A_ROW) return null;
  const reset = resetsAt === null ? Number.NaN : Date.parse(resetsAt);
  if (Number.isFinite(reset) && reset > now.getTime()) return new Date(reset);
  return new Date(now.getTime() + UNKNOWN_RESET_WAIT_MS);
}

export function laterUsageStop(
  held: UsageLimitStop | null,
  stop: UsageLimitStop,
  now: Date,
): UsageLimitStop {
  if (held === null) return stop;
  const heldEnds = usageWaitUntil(held.resetsAt, 0, now)!.getTime();
  const stopEnds = usageWaitUntil(stop.resetsAt, 0, now)!.getTime();
  return stopEnds > heldEnds ? stop : held;
}

export function usageWaitLine(agentName: string): string {
  return `${agentName} reached its usage limit. Spark waits for it to reset, then continues.`;
}

export function withUsageResumeNote(input: RunInput, wait: UsageWait): RunInput {
  if (wait.waits === 0 || !wait.resume) return input;
  return { ...input, prompt: `${USAGE_RESUME_NOTE}\n\n${input.prompt}` };
}
