import { waitedOn, waitingOnLabel, type BackgroundWait } from '@spark-outpost/contracts';
import { clock } from '../calendar/calendar-format.ts';

interface StepRun {
  step: string | null;
  waitingOn?: number | undefined;
  background?: BackgroundWait | undefined;
}

export function waitLabel(count: number, background?: BackgroundWait | null): string {
  return waitingOnLabel(count, background, clock);
}

export function waitedOnText(count: number, background?: BackgroundWait | null): string {
  return waitedOn(count, background, clock);
}

export function sleepingLine(wakesAt: number): string {
  return `Sleeping until ${clock(wakesAt)}`;
}

export const USAGE_WAIT_LABEL = 'Waiting for usage limit';

export function usageWaitLine(until: string, now = new Date()): string {
  const at = new Date(until);
  const sameDay = at.toDateString() === now.toDateString();
  const day = sameDay ? '' : `${at.toLocaleDateString([], { weekday: 'short' })} `;
  return `${USAGE_WAIT_LABEL} · resumes at ${day}${clock(at.getTime())}`;
}

export function runStep(run: StepRun): string | null {
  const { waitingOn, background } = run;
  if (waitingOn && background?.wakesAt !== undefined) return waitLabel(waitingOn, background);
  return run.step;
}
