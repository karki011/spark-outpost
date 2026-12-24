import { scoreMet } from '@spark-outpost/contracts';
import type { TrackedPull } from '../persistence/tracked-pulls.ts';

const REVIEW_THREAD = 'review_comment:';

export const OPEN_FOLLOW_UP_STATES = ['queued', 'needs_user', 'in_round', 'planned'] as const;

interface ReviewFacts {
  draft: boolean;
  headSha: string | null;
  checks: string | null;
  changesRequested: boolean;
  unresolvedThreads: boolean;
}

export type CleanBlocker =
  'draft' | 'checks' | 'changes_requested' | 'threads' | 'follow_up' | 'score' | 'branch';

function reviewBlockers(facts: ReviewFacts): CleanBlocker[] {
  const blockers: CleanBlocker[] = [];
  if (facts.draft) blockers.push('draft');
  if (facts.headSha === null || facts.checks !== 'passing') blockers.push('checks');
  if (facts.changesRequested) blockers.push('changes_requested');
  if (facts.unresolvedThreads) blockers.push('threads');
  return blockers;
}

export function cleanReview(facts: ReviewFacts): boolean {
  return reviewBlockers(facts).length === 0;
}

export function cleanBlockers(pull: TrackedPull, openItems: number): CleanBlocker[] {
  const { threads, threadCount } = pull.details;
  const blockers = reviewBlockers({
    draft: pull.draft,
    headSha: pull.headSha,
    checks: pull.checks,
    changesRequested: pull.review === 'changes_requested',
    unresolvedThreads:
      threadCount > threads.length ||
      threads.some((thread) => thread.key.startsWith(REVIEW_THREAD)),
  });
  const goal = pull.details.goal;
  if (goal?.branch) blockers.push('branch');
  if (goal?.score && (goal.head !== pull.headSha || !scoreMet(goal.score))) blockers.push('score');
  const followingUp = pull.phase === 'fixing' || pull.phase === 'confirming' || openItems > 0;
  return followingUp ? [...blockers, 'follow_up'] : blockers;
}

export function isClean(pull: TrackedPull, openItems: number): boolean {
  return pull.prState === 'open' && pull.followUp && cleanBlockers(pull, openItems).length === 0;
}

export function withCleanState(pull: TrackedPull, clean: boolean, now: Date): TrackedPull {
  if (!clean) return { ...pull, cleanSince: null };
  if (pull.cleanHeadSha === pull.headSha && (pull.cleanSince || !pull.details.goal)) return pull;
  return { ...pull, cleanHeadSha: pull.headSha, cleanSince: now };
}

export function shownClean(pull: TrackedPull): boolean {
  return (
    pull.prState === 'open' &&
    pull.cleanSince !== null &&
    pull.headSha !== null &&
    pull.cleanHeadSha === pull.headSha
  );
}
