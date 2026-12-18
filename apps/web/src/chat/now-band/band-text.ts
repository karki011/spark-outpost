import { stepActivity, type StepActivity } from '../status/step-activity.ts';
import type { LiveReport, Worker } from '../status/status-store.ts';
import { quietText } from '../status/status-text.ts';
import { STARTING } from '../turn/turn-mood.ts';
import { QUIET_MS } from '../status/use-status-line.ts';
import type { BandRow } from './band-model.ts';

export const NO_RESPONSE = 'no response yet';

const LEAD_DOING = 'choosing the next step';

function busyStep(step: string | null): StepActivity | null {
  const activity = step ? stepActivity(step) : null;
  return activity && activity.kind !== 'think' ? activity : null;
}

function idleDoing(worker: Pick<Worker, 'doing' | 'kind'>): string {
  return worker.doing ?? (worker.kind === 'lead' ? LEAD_DOING : 'thinking');
}

export function workDoing(work: Pick<LiveReport, 'step' | 'kind' | 'name' | 'doing' | 'todo'>) {
  const step = busyStep(work.step);
  const what = step ? (step.target ? `${step.verb} ${step.target}` : step.verb) : idleDoing(work);
  const who = work.kind === 'agent' ? what : `${work.name} · ${what}`;
  return work.todo ? `${who} · ${work.todo}` : who;
}

export function quietSince(work: LiveReport | null | undefined): number | null {
  if (!work) return null;
  const waiting = work.doing !== undefined && work.doing !== STARTING;
  return waiting || busyStep(work.step) ? null : work.outputAt;
}

export function quietNote(since: number | null, now: number): string | null {
  if (since === null) return null;
  const quiet = now - since;
  return quiet >= QUIET_MS ? quietText(quiet) : null;
}

function overdue(row: BandRow, now: number): boolean {
  return (
    row.kind === 'turn' &&
    row.detail === STARTING &&
    row.since !== null &&
    now - row.since >= QUIET_MS
  );
}

export function settledRows(rows: readonly BandRow[], now: number): BandRow[] {
  return rows.map((row) => (overdue(row, now) ? { ...row, detail: NO_RESPONSE } : row));
}
