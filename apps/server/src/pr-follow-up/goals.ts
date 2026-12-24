import {
  goalFor,
  scoreMet,
  scoreLabel,
  type PrWatch,
  type ScoreResult,
} from '@spark-outpost/contracts';
import type { PrFollowUpSettings } from '../persistence/pr-settings.ts';
import type { StoredFeedback } from '../persistence/pr-watches.ts';
import type { TrackedPull } from '../persistence/tracked-pulls.ts';
import { cleanBlockers, type CleanBlocker } from '../pr-tracking/clean.ts';
import { plainExcerpt } from '../pr-tracking/plain-text.ts';
import type { Discussion } from '../pr-tracking/details.ts';
import { MAX_REVIEWS } from '../pr-tracking/pages.ts';
import { noteKind } from './prompt.ts';

export function scoreOf(body: string) {
  let fence = '';
  const score = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .filter((line) => {
      if (/^(?: {4}| {0,3}\t)/.test(line)) return false;
      const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (!match) return !fence;
      const delimiter = match[1]!;
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && !match[2]!.trim()) fence = '';
      return false;
    })
    .join('\n')
    .replace(/<\/?(?:b|strong|h[1-6])>/gi, '')
    .match(
      /^[ \t#*_]*(?:(?:confidence|review|overall)\s+)?score[ \t:*_-]*([0-5])\s*\/\s*5(?!\d|\.\d)/im,
    );
  return score ? Number(score[1]) : null;
}

export function headScore(bot: string, reviews: Discussion['reviews'], head: string | null) {
  if (!head) return null;
  const latest = reviews.findLast(
    (r) => r.user?.login.toLowerCase() === bot && r.commit_id === head && r.state !== 'PENDING',
  );
  return latest && latest.state !== 'DISMISSED' ? scoreOf(latest.body ?? '') : null;
}

export function goalStatus(
  settings: PrFollowUpSettings,
  pull: TrackedPull,
  reviews: Discussion['reviews'],
  mergeState: string | null,
) {
  const goal = goalFor(settings.goals, pull.host + '/' + pull.owner + '/' + pull.repo, pull.number);
  if (!goal || (!goal.cap && !goal.score)) return undefined;
  const score = goal.score;
  const actual =
    score && settings.bots.has(score.bot) && reviews.length < MAX_REVIEWS
      ? headScore(score.bot, reviews, pull.headSha)
      : null;
  return {
    branch:
      mergeState === 'dirty'
        ? 'Merge conflict'
        : mergeState === 'behind'
          ? 'Behind base branch'
          : null,
    head: pull.headSha,
    cap: goal.cap,
    score: score ? { ...score, actual } : null,
  };
}

export function goalScore(pull: TrackedPull, head = pull.headSha): ScoreResult | undefined {
  const goal = pull.details.goal;
  if (!goal?.score) return;
  return goal.head === head ? goal.score : { ...goal.score, actual: null };
}

export function atCap(pull: TrackedPull) {
  const cap = pull.details.goal?.cap;
  return !!cap && pull.rounds >= cap;
}

const reasons: Record<CleanBlocker, string> = {
  draft: 'Draft',
  checks: 'Checks not passing',
  threads: 'Open review threads',
  changes_requested: 'Changes requested',
  follow_up: 'Open feedback',
  score: 'Score missing',
  branch: 'Branch update needed',
};

export function closing(pull: TrackedPull, items: StoredFeedback[]): PrWatch['closing'] {
  const goal = pull.details.goal;
  if (
    !goal ||
    goal.head !== pull.headSha ||
    goal.pending ||
    !pull.followUp ||
    pull.prState !== 'open' ||
    pull.phase === 'fixing' ||
    pull.phase === 'confirming' ||
    pull.lastError
  )
    return;
  const ready = !!pull.cleanSince && pull.cleanHeadSha === pull.headSha;
  const capped = atCap(pull);
  const quietMiss = pull.quietHead !== null && goal.score && !scoreMet(goal.score);
  if (!ready && !capped && !quietMiss) return;
  const fixed: string[] = [],
    pushedBack: string[] = [],
    remaining: string[] = [];
  const open = new Set(
    pull.details.threads.filter((t) => t.key.startsWith('review_comment:')).map((t) => t.key),
  );
  for (const item of items) {
    const text = item.label + ' · ' + plainExcerpt(item.body, 100);
    if (item.state === 'done' && item.reply) {
      const kind = noteKind(item.reply, item.triage === 'question');
      if (kind === 'fixed') fixed.push(text);
      if (kind === 'pushed_back') pushedBack.push(text);
    }
    if (item.state !== 'done' || open.has(item.sourceKey)) remaining.push(text);
  }
  const blockers = cleanBlockers(
    pull,
    items.filter((i) => i.state === 'needs_user' || i.state === 'queued').length,
  );
  const why = blockers.map((b) => {
    if (b === 'branch' && goal.branch) return goal.branch;
    if (b === 'score' && goal.score && !scoreMet(goal.score)) return scoreLabel(goal.score);
    return reasons[b];
  });
  return { ready, capped, reasons: why, fixed, pushedBack, remaining };
}
