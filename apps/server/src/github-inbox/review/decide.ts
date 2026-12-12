import {
  markedCounts,
  reviewRepoOn,
  type GithubInboxItem,
  type GithubInboxReviewSummary,
  type GithubReviewPostKind,
  type GithubReviewState,
  type WorkflowStepOutcome,
  type WorkflowStepState,
  type WorkflowRunStatus,
  type WorkflowRunStep,
  type WorkflowStep,
} from '@spark-outpost/contracts';
import type { StoredReviewSettings } from './settings.ts';

export const REVIEW_DEBOUNCE_MS = 2 * 60_000;

export const REVIEW_RETRY_MS = 10 * 60_000;

export function retryFailedBefore(now: Date): Date {
  return new Date(now.getTime() - REVIEW_RETRY_MS);
}

export const pullKeyOf = (pull: string) => pull.toLowerCase();

type Candidate = Pick<
  GithubInboxItem,
  'id' | 'repo' | 'group' | 'draft' | 'authorIsBot' | 'headSha'
>;

export function autoReviewAnywhere(settings: StoredReviewSettings): boolean {
  return (
    settings.reviewer !== null && settings.autoReview && settings.repos.some((entry) => entry.on)
  );
}

export function autoReviewWanted(
  item: Candidate,
  settings: StoredReviewSettings,
  reviewedHeads: ReadonlySet<string>,
): boolean {
  if (!autoReviewAnywhere(settings) || !reviewRepoOn(settings.repos, item.repo)) return false;
  if (item.group !== 'review_requested' || item.draft || item.authorIsBot) return false;
  return !reviewedHeads.has(item.headSha);
}

export function debouncedDue(now: Date): Date {
  return new Date(now.getTime() + REVIEW_DEBOUNCE_MS);
}

export interface LatestStep {
  state: WorkflowStepState;
  outcome: WorkflowStepOutcome | null;
  notChecked: number;
}

export interface LatestReview {
  state: GithubReviewState;
  headSha: string;
  posted: readonly GithubReviewPostKind[];
  body?: string | null;
  steps?: readonly LatestStep[];
}

const OUTCOME_RANK: Record<WorkflowStepOutcome, number> = { done: 0, partial: 1, blocked: 2 };

function worstOutcome(steps: readonly LatestStep[]): WorkflowStepOutcome | null {
  const outcomes = steps.flatMap((step) => (step.outcome ? [step.outcome] : []));
  if (outcomes.length === 0) return null;
  return outcomes.reduce((worst, next) =>
    OUTCOME_RANK[next] > OUTCOME_RANK[worst] ? next : worst,
  );
}

function stepProgress(steps: readonly LatestStep[]): { at: number; of: number } | null {
  if (steps.length === 0) return null;
  const settled = steps.filter((step) => step.state !== 'waiting' && step.state !== 'running');
  return { at: Math.min(settled.length + 1, steps.length), of: steps.length };
}

export function reviewSummary(
  latest: LatestReview | undefined,
  itemHeadSha: string,
): GithubInboxReviewSummary | null {
  if (!latest) return null;
  const posted = latest.posted.includes('approve')
    ? 'approve'
    : latest.posted.includes('comment')
      ? 'comment'
      : null;
  const steps = latest.steps ?? [];
  const finished = latest.state === 'done';
  return {
    state: latest.state,
    headSha: latest.headSha,
    stale: latest.headSha !== itemHeadSha,
    posted,
    counts: finished ? markedCounts(latest.body) : null,
    notChecked: finished ? steps.reduce((sum, step) => sum + step.notChecked, 0) : 0,
    outcome: finished ? worstOutcome(steps) : null,
    step: latest.state === 'running' ? stepProgress(steps) : null,
  };
}

export const POST_ACTIONS = ['comment', 'approve', 'reply', 'update'] as const;
export type PostAction = (typeof POST_ACTIONS)[number];

export const INLINE_COMMENT_LIMIT = 30;

export interface InlineCommentRequest {
  id?: number | undefined;
  path?: string | undefined;
  line?: number | undefined;
  side?: string | undefined;
  body: string;
}

export interface PostRequest {
  action: string;
  pull?: string | undefined;
  replyTo?: number | undefined;
  reviewId?: number | undefined;
  comments?: readonly InlineCommentRequest[] | undefined;
}

export interface PostGrant {
  pull: string;
  state: GithubReviewState;
  stopping: boolean;
  mayPost: boolean;
}

export const POST_REFUSALS = {
  notReview: 'This tool works only in a pull request review run that Spark started.',
  finished: 'This review has finished or is stopping, so nothing more is posted.',
  noPost: 'Posting is off: this pull request’s repository is not switched on in Review settings.',
  otherPull: 'This review run may post only on the pull request it was started for',
  action:
    'Only a review comment, an approval, a reply on this pull request’s review threads or an update of Spark’s own earlier review can be posted. Requesting changes, merging, pushing, dismissing and resolving are never allowed.',
  replyTo: 'A reply needs replyTo: the id of a review comment on this pull request.',
  replyComments: 'A reply takes no inline comments.',
  tooManyComments: `At most ${INLINE_COMMENT_LIMIT} inline comments can be posted at once.`,
  newComment:
    'Each inline comment of a comment or approve needs path and line, side LEFT or RIGHT when given, and no id.',
  editComment: 'Each inline comment of an update needs id (an inline comment of that review).',
  noEarlierReview: 'There is no earlier review Spark posted on this pull request to update.',
  notOurs: 'Spark did not post that review on this pull request, so it is not updated.',
  notInReview: 'That inline comment is not part of the review being updated, so nothing changed.',
} as const;

const isPostAction = (action: string): action is PostAction =>
  (POST_ACTIONS as readonly string[]).includes(action);

const newCommentValid = (comment: InlineCommentRequest) =>
  comment.id === undefined &&
  comment.path !== undefined &&
  comment.line !== undefined &&
  (comment.side === undefined || comment.side === 'LEFT' || comment.side === 'RIGHT');

const editValid = (comment: InlineCommentRequest) =>
  comment.id !== undefined &&
  comment.path === undefined &&
  comment.line === undefined &&
  comment.side === undefined;

function commentsRefusal(action: PostAction, comments: readonly InlineCommentRequest[]) {
  if (comments.length === 0) return null;
  if (action === 'reply') return POST_REFUSALS.replyComments;
  if (comments.length > INLINE_COMMENT_LIMIT) return POST_REFUSALS.tooManyComments;
  if (action === 'update') return comments.every(editValid) ? null : POST_REFUSALS.editComment;
  return comments.every(newCommentValid) ? null : POST_REFUSALS.newComment;
}

export function postRefusal(request: PostRequest, grant: PostGrant | null): string | null {
  if (!grant) return POST_REFUSALS.notReview;
  if (grant.state !== 'running' || grant.stopping) return POST_REFUSALS.finished;
  if (!grant.mayPost) return POST_REFUSALS.noPost;
  if (request.pull !== undefined && pullKeyOf(request.pull) !== pullKeyOf(grant.pull)) {
    return `${POST_REFUSALS.otherPull} (${grant.pull}).`;
  }
  if (!isPostAction(request.action)) return POST_REFUSALS.action;
  if (request.action === 'reply' && request.replyTo === undefined) return POST_REFUSALS.replyTo;
  return commentsRefusal(request.action, request.comments ?? []);
}

type PostEvent = 'COMMENT' | 'APPROVE' | 'REPLY' | 'UPDATE';

const POST_EVENTS: Record<PostAction, PostEvent> = {
  comment: 'COMMENT',
  approve: 'APPROVE',
  reply: 'REPLY',
  update: 'UPDATE',
};

export function postEvent(action: string): PostEvent | null {
  return isPostAction(action) ? POST_EVENTS[action] : null;
}

export interface RecordedPost {
  githubId: string;
  url: string | null;
}

const REPLY_URL = /#discussion_r\d+$/;

export function updateTarget(
  recorded: readonly RecordedPost[],
  requested: number | undefined,
): { reviewId: number } | { refusal: string } {
  const reviews = recorded
    .filter((post) => !(post.url && REPLY_URL.test(post.url)))
    .map((post) => Number(post.githubId))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (requested !== undefined) {
    return reviews.includes(requested)
      ? { reviewId: requested }
      : { refusal: POST_REFUSALS.notOurs };
  }
  const latest = reviews[0];
  return latest === undefined ? { refusal: POST_REFUSALS.noEarlierReview } : { reviewId: latest };
}

export function editsOutsideReview(
  comments: readonly InlineCommentRequest[],
  inReview: ReadonlySet<number>,
): boolean {
  return comments.some((comment) => comment.id === undefined || !inReview.has(comment.id));
}

export interface StepResult {
  stepId: string;
  state: string;
  outcome: string | null;
  refused: readonly { what?: unknown; reason?: unknown }[];
}

const REFUSAL_TEXT_LIMIT = 300;

function refusalText(refused: StepResult['refused']): string {
  return refused
    .map((item) => [item.what, item.reason].filter((part) => typeof part === 'string').join(': '))
    .filter((text) => text.length > 0)
    .join('; ')
    .slice(0, REFUSAL_TEXT_LIMIT);
}

function unfinishedAs(step: StepResult): string | null {
  if (step.outcome === 'partial' || step.outcome === 'blocked') return step.outcome;
  return step.state === 'failed' ? 'failed' : null;
}

function unfinishedWhy(step: StepResult, unfinished: string): string {
  return step.outcome === unfinished ? `its report says ${unfinished}` : 'it has no result';
}

function unfinishedWhat(unfinished: string): string {
  return unfinished === 'failed' ? 'failed' : `is ${unfinished}`;
}

export function earlierStepRefusal(steps: readonly StepResult[]): string | null {
  for (const step of steps) {
    const unfinished = unfinishedAs(step);
    if (!unfinished && step.refused.length === 0) continue;
    const refused = refusalText(step.refused);
    const what = unfinished ? unfinishedWhat(unfinished) : 'recorded refusals';
    const fallback = unfinished
      ? unfinishedWhy(step, unfinished)
      : `${step.refused.length} recorded`;
    const why = refused ? `refused: ${refused}` : fallback;
    return `Not approved: ${step.stepId} ${what} (${why}). Post a comment instead.`;
  }
  return null;
}

export const NO_REPLY = 'The reviewer finished without a reply.';
export const WORKFLOW_FAILED = 'The review stopped because a step failed.';
export const OUTCOME_UNKNOWN = 'The review’s outcome is unknown: Spark stopped while it ran.';

export interface ReviewEnd {
  state: Extract<GithubReviewState, 'done' | 'failed' | 'stopped'>;
  body: string | null;
  error: string | null;
}

function sinkSteps(steps: readonly Pick<WorkflowStep, 'id' | 'dependsOn'>[]): Set<string> {
  const parents = new Set(steps.flatMap((step) => step.dependsOn));
  return new Set(steps.filter((step) => !parents.has(step.id)).map((step) => step.id));
}

export function reviewEnd(
  status: Exclude<WorkflowRunStatus, 'running'>,
  definition: readonly Pick<WorkflowStep, 'id' | 'dependsOn'>[],
  steps: readonly Pick<WorkflowRunStep, 'stepId' | 'state' | 'note'>[],
  stopRequested: boolean,
): ReviewEnd {
  if (status === 'cancelled' || stopRequested) {
    return { state: 'stopped', body: null, error: null };
  }
  if (status === 'outcome_unknown') return { state: 'failed', body: null, error: OUTCOME_UNKNOWN };
  if (status === 'failed') {
    const failed = steps.find((step) => step.state === 'failed')?.note?.trim();
    return { state: 'failed', body: null, error: (failed || WORKFLOW_FAILED).slice(0, 2000) };
  }
  const sinks = sinkSteps(definition);
  const replies = steps
    .filter((step) => sinks.has(step.stepId) && step.state === 'succeeded')
    .map((step) => step.note?.trim() ?? '')
    .filter((note) => note.length > 0);
  if (replies.length === 0) return { state: 'failed', body: null, error: NO_REPLY };
  return { state: 'done', body: replies.join('\n\n---\n\n'), error: null };
}
