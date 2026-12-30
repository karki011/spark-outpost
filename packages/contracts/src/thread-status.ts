import { z } from 'zod';
import { runStatusSchema, type RunStatus } from './runs.ts';

export const threadStatusSchema = z.enum([
  'needs_you',
  'working',
  'held',
  'ready_for_review',
  'done',
]);
export type ThreadStatus = z.infer<typeof threadStatusSchema>;

export const threadPullStateSchema = z.enum(['open', 'merged', 'closed']);
export type ThreadPullState = z.infer<typeof threadPullStateSchema>;

export const threadFactsSchema = z.object({
  started: z.boolean(),
  archived: z.boolean(),
  needsInput: z.boolean(),
  runStatus: runStatusSchema.nullable(),
  taskQueued: z.boolean(),
  pullRequest: threadPullStateSchema.nullable(),
  keptChanges: z.boolean(),
  blocked: z.boolean().optional(),
  reviewRequested: z.boolean().optional(),
  checking: z.boolean().optional(),
  settled: z.boolean().optional(),
});
export type ThreadFacts = z.infer<typeof threadFactsSchema>;

export const THREAD_STATUS_WORDS: Record<ThreadStatus, string> = {
  needs_you: 'Needs you',
  working: 'Working',
  held: 'Held',
  ready_for_review: 'Ready for review',
  done: 'Done',
};

export const THREAD_GROUP_ORDER: readonly ThreadStatus[] = [
  'needs_you',
  'ready_for_review',
  'working',
  'held',
  'done',
];

export const THREAD_URGENCY_ORDER: readonly ThreadStatus[] = [
  'needs_you',
  'working',
  'ready_for_review',
  'held',
  'done',
];

export function byThreadUrgency<T extends { status: ThreadStatus; position: number }>(
  rows: readonly T[],
): T[] {
  const rank = (row: T) => THREAD_URGENCY_ORDER.indexOf(row.status);
  return rows.toSorted((a, b) => rank(a) - rank(b) || a.position - b.position);
}

const COUNT_WORDS: Record<Exclude<ThreadStatus, 'done'>, (count: number) => string> = {
  needs_you: (count) => (count === 1 ? '1 needs you' : `${count} need you`),
  working: (count) => `${count} working`,
  ready_for_review: (count) => `${count} ready`,
  held: (count) => `${count} held`,
};

export interface ThreadCount {
  status: ThreadStatus;
  text: string;
}

export function liveThreadCounts(statuses: readonly ThreadStatus[]): ThreadCount[] {
  if (statuses.length > 0 && statuses.every((status) => status === 'done')) {
    return [{ status: 'done', text: THREAD_STATUS_WORDS.done }];
  }
  return THREAD_URGENCY_ORDER.flatMap((status) => {
    const count = statuses.filter((other) => other === status).length;
    return status === 'done' || count === 0 ? [] : [{ status, text: COUNT_WORDS[status](count) }];
  });
}

const ENDED_BADLY: ReadonlySet<RunStatus> = new Set(['failed', 'cancelled', 'outcome_unknown']);
const IN_PROGRESS: ReadonlySet<RunStatus> = new Set(['queued', 'running']);

function waitsOnUser(facts: ThreadFacts): boolean {
  return facts.needsInput || facts.runStatus === 'awaiting_approval';
}

function turnInProgress(facts: ThreadFacts): boolean {
  return facts.runStatus !== null && IN_PROGRESS.has(facts.runStatus);
}

function needsUser(facts: ThreadFacts): boolean {
  if (waitsOnUser(facts)) return true;
  return facts.runStatus !== null && ENDED_BADLY.has(facts.runStatus);
}

function isWorking(facts: ThreadFacts): boolean {
  return facts.taskQueued || facts.checking === true || turnInProgress(facts);
}

function statusBeforeStart(facts: ThreadFacts): ThreadStatus {
  if (waitsOnUser(facts)) return 'needs_you';
  return turnInProgress(facts) ? 'working' : 'held';
}

function hasWorkToReview(facts: ThreadFacts): boolean {
  if (facts.runStatus !== 'succeeded') return false;
  if (facts.pullRequest === 'open') return true;
  return facts.pullRequest === null && (facts.keptChanges || facts.reviewRequested === true);
}

export function threadStatus(facts: ThreadFacts): ThreadStatus {
  if (facts.settled === true) return 'done';
  if (!facts.started) return statusBeforeStart(facts);
  if (needsUser(facts)) return 'needs_you';
  if (isWorking(facts)) return 'working';
  if (facts.archived) return 'done';
  if (facts.blocked) return 'needs_you';
  if (hasWorkToReview(facts)) return 'ready_for_review';
  return 'done';
}

export interface LiveThreads {
  needsYou: number;
  working: number;
}

export const NO_LIVE_THREADS: LiveThreads = { needsYou: 0, working: 0 };

export function leadStatus(own: ThreadStatus, threads: LiveThreads): ThreadStatus {
  if (own === 'needs_you' || threads.needsYou > 0) return 'needs_you';
  if (own === 'working' || threads.working > 0) return 'working';
  return own;
}
