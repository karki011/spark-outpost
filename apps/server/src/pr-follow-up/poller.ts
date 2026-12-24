import { goalStatus, atCap } from './goals.ts';
import { GitHubBackoff } from '../ship/github/rate-limit.ts';
import { readScheduledPull } from '../pr-tracking/check-ins.ts';
import { hostPace } from '../ship/github/guard.ts';
import { advisorEntry } from '../providers/catalog.ts';
import { getApproval } from '../persistence/approvals.ts';
import { withTransaction, type Queryable } from '../persistence/db.ts';
import {
  GoalChanged,
  requireCurrentGoal,
  prFollowUpSettings,
  type PrFollowUpSettings,
} from '../persistence/pr-settings.ts';
import { sparkPaused } from '../persistence/spark-pause.ts';
import {
  feedbackFor,
  insertFeedback,
  isWatch,
  updateFeedback,
  WATCHING_LINE,
  type Watch,
} from '../persistence/pr-watches.ts';
import {
  pullById,
  deferPulls,
  duePulls,
  savePull,
  type TrackedPull,
} from '../persistence/tracked-pulls.ts';
import {
  accessReason,
  endedPull,
  isRateLimited,
  pollProblemOf,
  readFacts,
  reopenedPull,
  statusChanged,
  trackOpenPull,
  withFacts,
} from '../pr-tracking/status.ts';
import { detailsOf, threadResolution } from '../pr-tracking/details.ts';
import { withOwnHead } from '../pr-tracking/track.ts';
import {
  isClean,
  OPEN_FOLLOW_UP_STATES,
  shownClean,
  withCleanState,
} from '../pr-tracking/clean.ts';
import { notifyAttention } from '../persistence/attention-items.ts';
import { syncPullTickets, syncsTickets } from '../tickets/ship-sync.ts';
import type { JevAccess } from '../advisor/jev-calls.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';
import { connectTo, nowOf, type FollowUpDeps } from './deps.ts';
import { readChecks, readComments, type PullFacts, type ReviewEntry } from './gather.ts';
import { afterDecision, finishRound, startRound, type PullBranch } from './round.ts';
import {
  BUSY_INTERVAL_SECONDS,
  MAX_INTERVAL_SECONDS,
  mergeRoundDue,
  mergeRoundKey,
  nextInterval,
  newSourceKeys,
  PAUSED_LINE,
  QUIET_LINE,
  roundDecision,
  stateFor,
  stillQuiet,
} from './rounds.ts';
import { triageFeedback } from './triage.ts';
import { settledNow, settledOnGitHub, type OnGitHub } from './sweep.ts';
import { isTrusted, writersAmong } from './trust.ts';

const TICK_MS = 15_000;
const MAX_ERROR_CHARS = 300;
const FOLLOW_UP_OFF_LINE = 'PR follow-up is off in Settings.';
const LOW_BUDGET_SECONDS = 10 * 60;
const RATE_LIMIT_LINE = 'GitHub’s rate limit is used up.';

async function jevAccess(
  deps: FollowUpDeps,
  db: Queryable,
  workspaceId: string,
): Promise<JevAccess | null> {
  if (!deps.jev) return null;
  const { rows } = await db.query<{ model: string | null }>(
    `SELECT model FROM advisor_connections
     WHERE workspace_id = $1 AND advisor = 'jev' AND disconnected_at IS NULL LIMIT 1`,
    [workspaceId],
  );
  if (!rows[0]) return null;
  return { deps: deps.jev, model: rows[0].model ?? advisorEntry('jev').defaultModel };
}

function reviewersOf(
  known: readonly string[],
  facts: PullFacts,
  reviews: readonly ReviewEntry[],
): string[] {
  const reviewed = reviews.flatMap((review) => (review.user ? [review.user.login] : []));
  const all = [...known, ...facts.requestedReviewers, ...reviewed];
  return [...new Set(all.map((login) => login.toLowerCase()))].sort();
}

async function ingest(
  deps: FollowUpDeps,
  watch: Watch,
  connection: GitHubConnection,
  settings: PrFollowUpSettings,
  facts: PullFacts,
): Promise<number> {
  const prAuthor = facts.author;
  const repo = { owner: watch.owner, name: watch.repo };
  const checks = await readChecks(connection, repo, watch.headSha!);
  watch.checks = checks.state;
  watch.failingChecks = checks.failingChecks;
  const comments = await readComments(connection, repo, watch.number, prAuthor);
  watch.knownReviewers = reviewersOf(watch.knownReviewers, facts, comments.reviews);
  const resolved = await threadResolution(connection, repo, watch.number, comments.discussion);
  watch.review = comments.review;
  watch.details = {
    goal: goalStatus(settings, watch, comments.reviews, facts.mergeState),
    checkRuns: checks.checkRuns,
    ...detailsOf(comments.discussion, resolved),
  };
  const onGitHub: OnGitHub = {
    prAuthor,
    resolved,
    inline: comments.inline,
    reviews: comments.reviews,
    checkRuns: checks.latest,
  };
  const known = await feedbackFor(deps.db, watch.id);
  await updateFeedback(deps.db, settledOnGitHub(known, onGitHub), { state: 'done' });
  const fresh = newSourceKeys(
    [...checks.failing, ...comments.gathered],
    new Set(known.map((item) => item.sourceKey)),
  );
  if (fresh.length === 0) return 0;
  const writers = await writersAmong(
    connection,
    repo,
    fresh.filter((item) => item.kind !== 'check').map((item) => item.author),
  );
  const signal = deps.signal ?? new AbortController().signal;
  const readings = await triageFeedback(
    await jevAccess(deps, deps.db, watch.workspaceId),
    { repo: `${watch.owner}/${watch.repo}`, number: watch.number },
    fresh,
    signal,
  );
  const triaged = fresh.map((item, index) => {
    const trusted = isTrusted(item, writers, settings.bots);
    const { triage, by } = readings[index]!;
    return {
      ...item,
      trusted,
      triage,
      triagedBy: by,
      state: settledNow({ ...item, trusted }, onGitHub)
        ? ('done' as const)
        : stateFor({ kind: item.kind, trusted }, triage, settings),
    };
  });
  return (await insertFeedback(deps.db, watch.id, triaged)).length;
}

function idleLine(waiting: number): string {
  if (waiting === 0) return WATCHING_LINE;
  const items = `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} you`;
  return `${items}. ${WATCHING_LINE}`;
}

async function decideNext(
  deps: FollowUpDeps,
  watch: Watch,
  branch: PullBranch,
  asks: boolean,
): Promise<Watch> {
  const queued = await feedbackFor(deps.db, watch.id, ['queued']);
  const key = mergeRoundKey(branch.mergeState, watch.headSha, branch.base);
  const merges = mergeRoundDue(key, watch.mergeRoundFor, asks) ? 1 : 0;
  const decision = roundDecision(watch.quietHead !== null, queued.length + merges, watch.requested);
  const capped = atCap(watch) && !watch.requested;
  if (capped || decision === 'quiet') {
    await withTransaction(deps.db, async (client) => {
      await requireCurrentGoal(client, watch);
      await updateFeedback(
        client,
        queued.map((item) => item.id),
        { state: 'needs_user' },
      );
    });
    if (!capped) return { ...watch, phase: 'needs_you', doing: QUIET_LINE, requested: false };
    const blocked =
      queued.length + merges > 0 ||
      (await feedbackFor(deps.db, watch.id, ['needs_user'])).length > 0;
    return {
      ...watch,
      phase: blocked ? 'needs_you' : 'watching',
      doing: 'Round limit reached. Automatic fixes have stopped.',
    };
  }
  if (decision === 'start' && (await sparkPaused(deps.db, watch.workspaceId))) {
    return { ...watch, phase: 'watching', doing: PAUSED_LINE };
  }
  if (decision === 'start') {
    await requireCurrentGoal(deps.db, watch);
    return startRound(deps, watch, queued, branch);
  }
  const waiting = (await feedbackFor(deps.db, watch.id, ['needs_user'])).length;
  return {
    ...watch,
    phase: waiting > 0 ? 'needs_you' : 'watching',
    doing: watch.quietHead !== null ? QUIET_LINE : idleLine(waiting),
    requested: false,
  };
}

const pending = (pull: TrackedPull) => pull.checks === 'pending';

async function follow(
  deps: FollowUpDeps,
  watch: Watch,
  seen: Watch,
  connection: GitHubConnection,
  settings: PrFollowUpSettings,
  facts: PullFacts,
): Promise<TrackedPull> {
  const added = await ingest(deps, seen, connection, settings, facts);
  const quietHead = stillQuiet(seen.quietHead, seen.headSha, added);
  const branch = { base: seen.base, mergeState: facts.mergeState };
  const next = await decideNext(deps, { ...seen, quietHead }, branch, settings.ask);
  return {
    ...next,
    intervalSeconds: nextInterval(watch.intervalSeconds, added > 0 || pending(next)),
  };
}

async function observe(
  deps: FollowUpDeps,
  pull: TrackedPull,
  settings: PrFollowUpSettings,
): Promise<TrackedPull> {
  const { connection, facts } = await readFacts(await connectTo(deps, pull), pull);
  const read = await withOwnHead(deps.db, pull, withFacts(pull, facts));
  if (facts.state !== 'open') {
    return { ...endedPull(read, facts.state), intervalSeconds: MAX_INTERVAL_SECONDS };
  }
  const seen = reopenedPull(read);
  if (busy(pull)) return seen;
  if (settings.enabled && isWatch(seen) && isWatch(pull)) {
    return follow(deps, pull, seen, connection, settings, facts);
  }
  const tracked = await trackOpenPull(connection, seen, settings, facts.mergeState);
  const off = isWatch(seen) && !settings.enabled;
  const next = off ? { ...tracked, doing: FOLLOW_UP_OFF_LINE } : tracked;
  return {
    ...next,
    intervalSeconds: nextInterval(pull.intervalSeconds, statusChanged(pull, next) || pending(next)),
  };
}

async function advance(
  deps: FollowUpDeps,
  pull: TrackedPull,
  settings: PrFollowUpSettings,
): Promise<TrackedPull> {
  if (isWatch(pull) && pull.phase === 'fixing') return finishRound(deps, pull);
  if (isWatch(pull) && pull.phase === 'confirming' && pull.approvalId) {
    const approval = await getApproval(deps.db, pull.approvalId);
    if (!approval) return { ...pull, phase: 'watching', approvalId: null };
    return afterDecision(deps, pull, approval);
  }
  return observe(deps, pull, settings);
}

function busy(pull: TrackedPull): boolean {
  return pull.phase === 'fixing' || pull.phase === 'confirming';
}

function schedule(deps: FollowUpDeps, pull: TrackedPull): TrackedPull {
  const now = nowOf(deps);
  const usual = busy(pull) ? BUSY_INTERVAL_SECONDS : pull.intervalSeconds;
  const low = hostPace(pull.workspaceId, pull.host, now.getTime()).low;
  const seconds = low ? Math.max(usual, LOW_BUDGET_SECONDS) : usual;
  return { ...pull, lastPolledAt: now, nextPollAt: new Date(now.getTime() + seconds * 1000) };
}

function failed(pull: TrackedPull, error: unknown): TrackedPull {
  const message = error instanceof Error ? error.message : String(error);
  const reason = accessReason(pull, error);
  return {
    ...pull,
    lastError: message.slice(0, MAX_ERROR_CHARS),
    pollProblem: pollProblemOf(error),
    statusReason: reason ?? pull.statusReason,
    intervalSeconds: reason ? MAX_INTERVAL_SECONDS : nextInterval(pull.intervalSeconds, false),
  };
}

async function withClean(deps: FollowUpDeps, pull: TrackedPull): Promise<TrackedPull> {
  const openItems = pull.followUp
    ? (await feedbackFor(deps.db, pull.id, OPEN_FOLLOW_UP_STATES)).length
    : 0;
  return withCleanState(pull, isClean(pull, openItems), nowOf(deps));
}

async function afterSave(deps: FollowUpDeps, before: TrackedPull, saved: TrackedPull) {
  const cleanMoved =
    before.cleanHeadSha !== saved.cleanHeadSha ||
    before.cleanSince?.getTime() !== saved.cleanSince?.getTime();
  if (cleanMoved || shownClean(before) !== shownClean(saved)) {
    await notifyAttention(deps.db, saved.conversationId);
  }
  if (!syncsTickets(saved)) return;
  const ticketDeps = {
    db: deps.db,
    workspaceId: saved.workspaceId,
    secrets: deps.github.secrets,
    fetch: deps.github.fetch,
  };
  await syncPullTickets(ticketDeps, saved).catch((error: unknown) => {
    console.error(`Ticket sync for ${saved.url} failed`, error);
  });
}

export interface Polled {
  pull: TrackedPull;
  rateLimited: boolean | GitHubBackoff;
}

async function poll(deps: FollowUpDeps, pull: TrackedPull): Promise<Polled> {
  const now = nowOf(deps);
  if (pull.rateLimitUntil && pull.rateLimitUntil > now) return { pull, rateLimited: false };
  const settings = await prFollowUpSettings(deps.db, pull.workspaceId);
  let next: TrackedPull;
  let rateLimited: boolean | GitHubBackoff = false;
  try {
    next = { ...(await advance(deps, pull, settings)), lastError: null, pollProblem: null };
  } catch (error) {
    if (error instanceof GoalChanged)
      return { pull: (await pullById(deps.db, pull.id)) ?? pull, rateLimited: false };
    rateLimited = error instanceof GitHubBackoff ? error : isRateLimited(error);
    next = failed(pull, error);
  }
  if (!next.details.goal && (next.lastError || busy(pull))) {
    next.details = { ...next.details, goal: goalStatus(settings, next, [], null) };
  }
  if (busy(pull) && next.details.goal && !busy(next)) {
    next.details = { ...next.details, goal: { ...next.details.goal, pending: true } };
    next.intervalSeconds = BUSY_INTERVAL_SECONDS;
  }
  const checked =
    next.details.goal && (busy(pull) || next.lastError)
      ? { ...next, cleanSince: null }
      : await withClean(deps, next);
  const scheduled = { ...schedule(deps, checked), refreshRequested: false };
  const clock = nowOf(deps).getTime();
  const pace = hostPace(pull.workspaceId, pull.host, clock);
  const backoff = rateLimited instanceof GitHubBackoff ? rateLimited.until : 0;
  const resume = Math.max(pace.until, pace.lowUntil ?? 0, backoff);
  const retryAt = resume > clock ? new Date(resume) : rateLimited ? scheduled.nextPollAt : null;
  const saved = await savePull(deps.db, scheduled, retryAt);
  await afterSave(deps, pull, saved);
  return { pull: saved, rateLimited };
}

export async function pollWatch(deps: FollowUpDeps, pull: TrackedPull): Promise<TrackedPull> {
  return (await poll(deps, pull)).pull;
}

async function pauseHost(
  deps: FollowUpDeps,
  limited: TrackedPull,
  backoff: GitHubBackoff | null,
): Promise<void> {
  const now = nowOf(deps).getTime();
  const reset = backoff?.until ?? 0;
  const until = new Date(reset > now ? reset : now + MAX_INTERVAL_SECONDS * 1000);
  await deferPulls(
    deps.db,
    limited.workspaceId,
    limited.host,
    until,
    limited.lastError ?? RATE_LIMIT_LINE,
    backoff?.method ?? null,
  );
}

export async function pollDue(deps: FollowUpDeps): Promise<number> {
  const pulls = await duePulls(deps.db, nowOf(deps));
  const paused = new Set<string>();
  let polled = 0;
  for (const pull of pulls) {
    const key = `${pull.workspaceId} ${pull.host}`;
    if (paused.has(key) || (pull.rateLimitUntil && pull.rateLimitUntil > nowOf(deps))) continue;
    const regularDue =
      (pull.phase !== 'done' || pull.prState === 'closed' || pull.refreshRequested) &&
      pull.nextPollAt <= nowOf(deps);
    if (pull.checkIn?.requested && (!regularDue || busy(pull))) {
      const backoff = await readScheduledPull(deps, pull);
      if (backoff) {
        paused.add(key);
        await pauseHost(
          deps,
          { ...pull, lastError: RATE_LIMIT_LINE },
          backoff instanceof GitHubBackoff ? backoff : null,
        );
        continue;
      }
      if (!regularDue) continue;
    }
    const result = await poll(deps, pull);
    polled += 1;
    if (!result.rateLimited) continue;
    paused.add(key);
    await pauseHost(
      deps,
      result.pull,
      result.rateLimited instanceof GitHubBackoff ? result.rateLimited : null,
    );
  }
  return polled;
}

export interface PrFollowUp {
  wake(): void;
  stop(): Promise<void>;
}

export function startPrFollowUp(deps: FollowUpDeps, tickMs = TICK_MS): PrFollowUp {
  let stopped = false;
  let wakeRequested = false;
  let wakeUp: (() => void) | null = null;
  const sleep = () =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, tickMs);
      wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  const loop = (async () => {
    while (!stopped) {
      wakeRequested = false;
      wakeUp = null;
      await pollDue(deps).catch((error: unknown) => {
        console.error('PR follow-up poll failed', error);
      });
      if (!stopped && !wakeRequested) await sleep();
    }
  })();
  return {
    wake() {
      wakeRequested = true;
      wakeUp?.();
    },
    async stop() {
      stopped = true;
      wakeUp?.();
      await loop;
    },
  };
}
