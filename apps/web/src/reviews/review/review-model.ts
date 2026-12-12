import {
  FINDING_SEVERITIES,
  findingCounts,
  reviewFindingsIn,
  saysNoFindings,
  type FindingSeverity,
  type GithubInboxReviewSummary,
  type GithubReview,
  type GithubReviewPosted,
  type GithubReviewState,
  type GithubReviewStep,
  type ReviewFinding,
  type ReviewFindingCounts,
} from '@spark-outpost/contracts';
import { webLink } from '../../links/web-link.ts';

export type StatusTone = 'quiet' | 'run' | 'ok' | 'warn' | 'bad' | 'done';
export type StatusIcon = 'clock' | 'spin' | 'check' | 'list' | 'half' | 'x' | 'alert' | 'stop';

export interface StatusPart {
  text: string;
  hot: boolean;
}

export interface ReviewStatus {
  tone: StatusTone;
  icon: StatusIcon;
  word: string;
  sub: StatusPart[];
}

export const SEVERITY_WORD: Record<FindingSeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export function isWorking(state: GithubReviewState): boolean {
  return state === 'queued' || state === 'running';
}

export function latestReview(reviews: readonly GithubReview[] | undefined): GithubReview | null {
  return reviews?.[0] ?? null;
}

export function reviewMark(reviews: readonly GithubReview[] | undefined): string | undefined {
  if (reviews === undefined) return undefined;
  const latest = latestReview(reviews);
  return latest ? `${latest.id}:${latest.state}` : '';
}

export function countParts(counts: ReviewFindingCounts): StatusPart[] {
  return FINDING_SEVERITIES.filter((severity) => counts[severity] > 0).map((severity) => ({
    text: `${counts[severity]} ${severity}`,
    hot: severity === 'critical' || severity === 'high',
  }));
}

const plain = (text: string): StatusPart[] => [{ text, hot: false }];

function doneStatus(
  counts: ReviewFindingCounts | null,
  notChecked: number,
  outcome: GithubInboxReviewSummary['outcome'],
): ReviewStatus {
  const found = counts ? countParts(counts) : [];
  if (outcome === 'partial' || outcome === 'blocked' || notChecked > 0) {
    const missed = notChecked > 0 ? plain(`${notChecked} not checked`) : [];
    return { tone: 'warn', icon: 'half', word: 'Partial', sub: [...found, ...missed] };
  }
  if (counts && found.length === 0) {
    return { tone: 'ok', icon: 'check', word: 'No findings', sub: [] };
  }
  return { tone: 'done', icon: 'list', word: 'Reviewed', sub: found };
}

export function rowStatus(summary: GithubInboxReviewSummary | null): ReviewStatus | null {
  if (!summary) return null;
  const stale = summary.stale ? plain('earlier commit') : [];
  switch (summary.state) {
    case 'queued':
      return { tone: 'quiet', icon: 'clock', word: 'Queued', sub: [] };
    case 'running':
      return {
        tone: 'run',
        icon: 'spin',
        word: 'Reviewing',
        sub: summary.step ? plain(`step ${summary.step.at} of ${summary.step.of}`) : [],
      };
    case 'failed':
      return { tone: 'bad', icon: 'x', word: 'Failed', sub: stale };
    case 'stopped':
      return { tone: 'quiet', icon: 'stop', word: 'Stopped', sub: stale };
    case 'done': {
      const status = doneStatus(summary.counts, summary.notChecked, summary.outcome);
      return { ...status, sub: [...status.sub, ...stale] };
    }
  }
}

export interface ParsedReview {
  findings: ReviewFinding[];
  counts: ReviewFindingCounts;
  marked: boolean;
  notChecked: string[];
}

export function parsedReview(review: Pick<GithubReview, 'body' | 'steps'>): ParsedReview {
  const findings = reviewFindingsIn(review.body);
  return {
    findings,
    counts: findingCounts(findings),
    marked: findings.length > 0 || saysNoFindings(review.body),
    notChecked: review.steps.flatMap((step) => step.notChecked),
  };
}

function worstOutcome(steps: readonly GithubReviewStep[]): 'blocked' | 'partial' | null {
  const outcomes = steps.map((step) => step.outcome);
  if (outcomes.includes('blocked')) return 'blocked';
  return outcomes.includes('partial') ? 'partial' : null;
}

export interface Verdict {
  tone: StatusTone;
  icon: StatusIcon;
  line: string;
  chip: string;
}

export function reviewVerdict(review: Pick<GithubReview, 'state' | 'body' | 'steps'>): Verdict {
  if (review.state === 'queued') {
    return { tone: 'quiet', icon: 'clock', line: 'Waiting to start', chip: 'Queued' };
  }
  if (review.state === 'running') {
    return { tone: 'run', icon: 'spin', line: 'Reviewing', chip: 'Reviewing' };
  }
  if (review.state === 'failed') {
    return { tone: 'bad', icon: 'x', line: 'The review failed', chip: 'Failed' };
  }
  if (review.state === 'stopped') {
    return { tone: 'quiet', icon: 'stop', line: 'The review was stopped', chip: 'Stopped' };
  }
  const parsed = parsedReview(review);
  if (parsed.counts.critical + parsed.counts.high > 0) {
    return {
      tone: 'bad',
      icon: 'alert',
      line: 'Needs changes before merging',
      chip: 'Needs changes',
    };
  }
  if (worstOutcome(review.steps) || parsed.notChecked.length > 0) {
    return { tone: 'warn', icon: 'half', line: 'Reviewed in part', chip: 'Partial' };
  }
  if (!parsed.marked) return { tone: 'done', icon: 'list', line: 'Reviewed', chip: 'Reviewed' };
  if (parsed.findings.length === 0) {
    return { tone: 'ok', icon: 'check', line: 'No findings', chip: 'No findings' };
  }
  return { tone: 'done', icon: 'list', line: 'Reviewed, nothing blocking', chip: 'Reviewed' };
}

export function tookText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds} s`;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function span(from: string | null, to: string | null, now: number): number | null {
  if (!from) return null;
  return (to ? Date.parse(to) : now) - Date.parse(from);
}

const stepsWord = (count: number) => (count === 1 ? '1 step' : `${count} steps`);

export function reviewerFacts(review: GithubReview): string {
  const took = review.finishedAt ? span(review.startedAt, review.finishedAt, 0) : null;
  return [
    review.reviewer.name,
    review.reviewer.kind === 'workflow' ? 'Workflow' : 'Spark',
    ...(review.steps.length > 0 ? [stepsWord(review.steps.length)] : []),
    ...(took === null ? [] : [`took ${tookText(took)}`]),
  ].join(' · ');
}

export function liveFacts(review: GithubReview): string {
  return [
    review.reviewer.kind === 'workflow' ? 'Workflow' : 'Spark',
    ...(review.steps.length > 0 ? [stepsWord(review.steps.length)] : []),
  ].join(' · ');
}

export interface StepView {
  tone: StatusTone;
  icon: StatusIcon | 'ring';
  word: string;
  time: string | null;
}

export function stepView(step: GithubReviewStep, now: number): StepView {
  const ran = span(step.startedAt, step.finishedAt, now);
  switch (step.state) {
    case 'waiting':
      return { tone: 'quiet', icon: 'ring', word: 'Waiting', time: null };
    case 'running':
      return {
        tone: 'run',
        icon: 'spin',
        word: 'Working',
        time: ran === null ? null : clockText(ran),
      };
    case 'succeeded': {
      const time = ran === null ? null : tookText(ran);
      if (step.outcome === 'blocked') return { tone: 'warn', icon: 'half', word: 'Blocked', time };
      if (step.outcome === 'partial') return { tone: 'warn', icon: 'half', word: 'Partial', time };
      return { tone: 'ok', icon: 'check', word: 'Done', time };
    }
    case 'failed':
      return { tone: 'bad', icon: 'x', word: 'Failed', time: ran === null ? null : tookText(ran) };
    case 'skipped':
      return { tone: 'quiet', icon: 'ring', word: 'Skipped', time: null };
    case 'cancelled':
      return { tone: 'quiet', icon: 'stop', word: 'Stopped', time: null };
  }
}

export interface PostedView {
  text: string;
  approval: boolean;
  at: string;
  href: string | null;
}

function postedText(post: GithubReviewPosted): string {
  const notes = post.inlineComments ?? 0;
  const what = post.kind === 'approve' ? 'An approval' : 'A comment';
  if (notes === 0) return what;
  return `${what} with ${notes === 1 ? '1 inline note' : `${notes} inline notes`}`;
}

export function postedViews(review: Pick<GithubReview, 'posted'>): PostedView[] {
  return review.posted.map((post) => ({
    text: postedText(post),
    approval: post.kind === 'approve',
    at: post.at,
    href: (post.url && webLink(post.url)) || null,
  }));
}

const sameDay = (left: Date, right: Date) => left.toDateString() === right.toDateString();

export function dayTime(iso: string, now: number): string {
  const when = new Date(iso);
  const today = new Date(now);
  const time = when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (sameDay(when, today)) return `Today ${time}`;
  if (sameDay(when, new Date(now - 24 * 60 * 60_000))) return `Yesterday ${time}`;
  const day = when.toLocaleDateString(undefined, {
    weekday: 'short',
    ...(now - when.getTime() > 6 * 24 * 60 * 60_000 ? { month: 'short', day: 'numeric' } : {}),
  });
  return `${day} ${time}`;
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export interface NamePart {
  text: string;
  code: boolean;
}

export function nameParts(name: string): NamePart[] {
  return name
    .split('`')
    .map((text, index) => ({ text, code: index % 2 === 1 }))
    .filter((part) => part.text.length > 0);
}

export function activityTime(at: number | null, startedAt: string | null): string | null {
  if (at === null || !startedAt) return null;
  return clockText(at - Date.parse(startedAt));
}

export function reviewedEarlierCommit(
  review: Pick<GithubReview, 'headSha'>,
  pull: { headSha: string },
): boolean {
  return pull.headSha !== '' && review.headSha.toLowerCase() !== pull.headSha.toLowerCase();
}
