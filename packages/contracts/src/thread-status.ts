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

const ENDED_BADLY: ReadonlySet<RunStatus> = new Set(['failed', 'cancelled', 'outcome_unknown']);
const IN_PROGRESS: ReadonlySet<RunStatus> = new Set(['queued', 'running']);

function needsUser(facts: ThreadFacts): boolean {
  if (facts.needsInput || facts.runStatus === 'awaiting_approval') return true;
  return facts.runStatus !== null && ENDED_BADLY.has(facts.runStatus);
}

function isWorking(facts: ThreadFacts): boolean {
  if (facts.taskQueued || facts.checking === true) return true;
  return facts.runStatus !== null && IN_PROGRESS.has(facts.runStatus);
}

function hasWorkToReview(facts: ThreadFacts): boolean {
  if (facts.runStatus !== 'succeeded') return false;
  if (facts.pullRequest === 'open') return true;
  return facts.pullRequest === null && (facts.keptChanges || facts.reviewRequested === true);
}

export function threadStatus(facts: ThreadFacts): ThreadStatus {
  if (!facts.started) return 'held';
  if (needsUser(facts)) return 'needs_you';
  if (isWorking(facts)) return 'working';
  if (facts.archived) return 'done';
  if (facts.blocked) return 'needs_you';
  if (hasWorkToReview(facts)) return 'ready_for_review';
  return 'done';
}
