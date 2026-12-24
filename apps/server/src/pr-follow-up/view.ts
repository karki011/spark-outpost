import { checkHistory } from '../pr-tracking/check-ins.ts';
import {
  shownChatTitle,
  type PrThreadStatus,
  type PrWatch,
  type PrWatchList,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { feedbackFor, feedbackView, type StoredFeedback } from '../persistence/pr-watches.ts';
import { threadPullsOf, trackedPullsOf, type TrackedPull } from '../persistence/tracked-pulls.ts';
import { shownClean } from '../pr-tracking/clean.ts';

import { closing, goalScore } from './goals.ts';
import { noteKind, type NoteKind } from './prompt.ts';

const OPEN_STATES = new Set(['queued', 'held', 'needs_user', 'in_round', 'planned']);

const DONE_STATUS: Record<NoteKind, PrThreadStatus> = {
  fixed: 'fixed',
  pushed_back: 'pushed_back',
  answer: 'answered',
  left: 'needs_you',
};

function threadStatus(item: StoredFeedback | undefined): PrThreadStatus | null {
  if (!item) return null;
  if (item.state === 'needs_user' || item.state === 'held') return 'needs_you';
  if (item.state === 'in_round' || item.state === 'planned') return 'fixing';
  if (item.state !== 'done') return null;
  return DONE_STATUS[noteKind(item.reply, item.triage === 'question')];
}

export async function watchView(db: Queryable, watch: TrackedPull, excerptChars?: number) {
  const items = await feedbackFor(db, watch.id);
  const bySource = new Map(items.map((item) => [item.sourceKey, item]));
  const view: PrWatch = {
    checkIn: watch.checkIn,
    id: watch.id,
    conversationId: watch.conversationId,
    repo: `${watch.owner}/${watch.repo}`,
    number: watch.number,
    url: watch.url,
    title: watch.title,
    branch: watch.branch,
    base: watch.base,
    outside: watch.outside,
    followUp: watch.followUp,
    opened: {
      via: watch.openedVia,
      by: watch.openedBy,
      runId: watch.openedRunId,
      at: watch.openedAt.toISOString(),
    },
    phase: watch.phase,
    doing: watch.doing,
    prState: watch.prState,
    draft: watch.draft,
    additions: watch.additions,
    deletions: watch.deletions,
    checks: watch.checks,
    failingChecks: watch.failingChecks,
    review: watch.review,
    unknownReason: watch.statusReason,
    rounds: watch.rounds,
    quiet: watch.quietHead !== null,
    newComments: items.filter((item) => item.kind !== 'check' && OPEN_STATES.has(item.state))
      .length,
    approvalId: watch.approvalId,
    roundRunId: watch.phase === 'fixing' ? watch.roundRunId : null,
    headSha: watch.headSha,
    lastPolledAt: watch.lastPolledAt?.toISOString() ?? null,
    nextPollAt: watch.phase === 'done' ? null : watch.nextPollAt.toISOString(),
    pollProblem: watch.pollProblem,
    lastError: watch.lastError,
    items: items.map((item) => feedbackView(item, excerptChars)),
    details: {
      ...watch.details,
      threads: watch.details.threads.map((thread) => ({
        ...thread,
        status: threadStatus(bySource.get(thread.key)),
      })),
    },
    ticketSync: watch.ticketSync,
    clean: shownClean(watch),
    score: goalScore(watch),
    closing: closing(watch, items),
    roundOutcomes: watch.roundOutcomes,
  };
  return view;
}

export async function conversationWatches(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<PrWatch[]> {
  const watches = await trackedPullsOf(db, workspaceId, conversationId);
  if (!watches.length) return [];
  const history = await checkHistory(db, conversationId);
  return Promise.all(
    watches.map(async (watch) => ({
      ...(await watchView(db, watch)),
      checkResults: history.filter((r) => r.watch_id === watch.id),
    })),
  );
}

export async function chatPullList(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<Required<PrWatchList>> {
  const [watches, threadPulls] = await Promise.all([
    conversationWatches(db, workspaceId, conversationId),
    threadPullsOf(db, workspaceId, conversationId),
  ]);
  const threadWatches = await Promise.all(
    threadPulls.map(async ({ pull, thread }) => ({
      ...(await watchView(db, pull)),
      thread: { id: thread.id, title: shownChatTitle(thread.title) },
    })),
  );
  return { watches, threadWatches };
}
