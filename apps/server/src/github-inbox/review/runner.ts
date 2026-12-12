import { parsePullLink, type GithubReview, type PullLink } from '@spark-outpost/contracts';
import { GatedProviderMissingError, gatedRunTarget } from '../../api/run-target.ts';
import { BadRequestError } from '../../api/validation.ts';
import { workflowStore, type WorkflowStore } from '../../crew-flows/workflow-store.ts';
import { loadGithubInbox } from '../load.ts';
import { sparkPaused } from '../../persistence/spark-pause.ts';
import type { GitHubDeps } from '../../ship/github/access.ts';
import { stopRun } from '../../workflow/stop-run.ts';
import {
  autoReviewAnywhere,
  autoReviewWanted,
  debouncedDue,
  pullKeyOf,
  retryFailedBefore,
} from './decide.ts';
import { linkPullRuns, unlinkedPullRuns } from './link-runs.ts';
import { GitHubApiError } from '../../ship/github/connection.ts';
import { connectionForPull, reachablePull, readPullBasics, ReviewSetupError } from './material.ts';
import {
  claimDueReviews,
  enqueueReview,
  reclaimStrandedReviews,
  requestStop,
  reviewedHeads,
  type ReviewerSnapshot,
} from './queue.ts';
import { settleRunningReviews, settleReviewOfWorkflowRun } from './settle.ts';
import { reviewSettings, reviewerName, type StoredReviewSettings } from './settings.ts';
import { startReview, type ReviewStartDeps } from './start.ts';
import { getReview } from './views.ts';

export const STRANDED_REVIEW_MS = 60_000;
const CHECK_EVERY_MS = 30_000;

export type ReviewRunnerDeps = ReviewStartDeps;

export function reviewRunnerDeps(
  github: GitHubDeps,
  options: { store?: WorkflowStore | undefined; fixedRunProvider?: string | undefined } = {},
): ReviewRunnerDeps {
  const { db, workspaceId } = github;
  return {
    db,
    workspaceId,
    store: options.store ?? workflowStore(),
    github,
    runTarget: () =>
      gatedRunTarget(
        { db, workspaceId, fixedRunProvider: options.fixedRunProvider },
        REVIEW_ROLE,
      ).catch((error: unknown) => {
        throw error instanceof GatedProviderMissingError
          ? new ReviewSetupError(error.message)
          : error;
      }),
    now: () => new Date(),
  };
}

export const REVIEW_ROLE = 'GitHub reviews';

export const NO_REVIEWER = 'Pick a Spark or workflow to review with first.';

async function snapshotOf(
  deps: ReviewRunnerDeps,
  settings: StoredReviewSettings,
): Promise<ReviewerSnapshot | null> {
  if (!settings.reviewer) return null;
  const name = await reviewerName(deps.db, deps.workspaceId, deps.store, settings.reviewer);
  return name ? { ...settings.reviewer, name } : null;
}

export async function queueAutoReviews(deps: ReviewRunnerDeps): Promise<number> {
  const settings = await reviewSettings(deps.db, deps.workspaceId);
  if (!autoReviewAnywhere(settings)) return 0;
  const reviewer = await snapshotOf(deps, settings);
  if (!reviewer) return 0;
  const inbox = await loadGithubInbox(deps.github);
  const heads = await reviewedHeads(
    deps.db,
    deps.workspaceId,
    inbox.items.map((item) => item.id),
    retryFailedBefore(deps.now()),
  );
  const wanted = inbox.items.filter((item) =>
    autoReviewWanted(item, settings, heads.get(pullKeyOf(item.id)) ?? new Set()),
  );
  const dueAt = debouncedDue(deps.now());
  for (const item of wanted) {
    await enqueueReview(deps.db, {
      workspaceId: deps.workspaceId,
      pull: item.id,
      headSha: item.headSha,
      reviewer,
      source: 'auto',
      dueAt,
    });
  }
  return wanted.length;
}

export async function startDueReviews(deps: ReviewRunnerDeps): Promise<void> {
  const now = deps.now();
  const claims = [
    ...(await reclaimStrandedReviews(deps.db, deps.workspaceId, now, STRANDED_REVIEW_MS)),
    ...(await claimDueReviews(deps.db, deps.workspaceId, now)),
  ];
  for (const claim of claims) await startReview(deps, claim);
}

export async function linkRunsStartedElsewhere(deps: ReviewRunnerDeps): Promise<number> {
  const runs = await unlinkedPullRuns(deps.db, deps.workspaceId, deps.now());
  if (runs.length === 0) return 0;
  const inbox = await loadGithubInbox(deps.github);
  return linkPullRuns(deps.db, deps.workspaceId, runs, inbox.items);
}

export const STOP_IN_CHAT = 'This review runs in a chat. Stop it there.';

export async function checkReviews(deps: ReviewRunnerDeps): Promise<void> {
  await linkRunsStartedElsewhere(deps).catch((error: unknown) => {
    console.error('Could not link workflow runs to their pull requests', error);
  });
  await settleRunningReviews(deps.db, deps.workspaceId, deps.now(), STRANDED_REVIEW_MS);
  if (await sparkPaused(deps.db, deps.workspaceId)) return;
  await startDueReviews(deps);
  await queueAutoReviews(deps).catch((error: unknown) => {
    console.error('Could not look for pull requests to review', error);
  });
}

export const NOT_A_PULL_LINK = 'That is not a link to a GitHub pull request.';

async function connectionForLink(deps: ReviewRunnerDeps, link: PullLink) {
  const found = await reachablePull(deps.github, link.pull, link.host);
  if (!found) throw new ReviewSetupError('No GitHub connection reaches this repository.');
  return found;
}

export interface ReviewNowRequest {
  pull?: string | undefined;
  link?: string | undefined;
}

export async function requestReviewNow(
  deps: ReviewRunnerDeps,
  request: ReviewNowRequest,
): Promise<GithubReview> {
  const link = request.link === undefined ? null : parsePullLink(request.link);
  const pull = link?.pull ?? request.pull;
  if (pull === undefined || (request.link !== undefined && !link)) {
    throw new BadRequestError(NOT_A_PULL_LINK);
  }
  const reviewer = await snapshotOf(deps, await reviewSettings(deps.db, deps.workspaceId));
  if (!reviewer) throw new BadRequestError(NO_REVIEWER);
  const detail = await (link ? connectionForLink(deps, link) : connectionForPull(deps.github, pull))
    .then(({ connection, linked }) => readPullBasics(connection, linked))
    .catch((error: unknown) => {
      if (error instanceof ReviewSetupError) throw new BadRequestError(error.message);
      if (error instanceof GitHubApiError && error.status === 404) {
        throw new BadRequestError(
          'GitHub has no such pull request, or your connection can’t see it.',
        );
      }
      throw error;
    });
  if (detail.state !== 'open') throw new BadRequestError('This pull request is closed.');
  const id = await enqueueReview(deps.db, {
    workspaceId: deps.workspaceId,
    pull,
    headSha: detail.head.sha,
    reviewer,
    source: link ? 'link' : 'manual',
    dueAt: deps.now(),
    link: link
      ? {
          host: link.host,
          title: detail.title,
          author: detail.user?.login ?? '',
          url: detail.html_url,
        }
      : undefined,
  });
  const review = await getReview(deps.db, deps.workspaceId, id);
  if (!review) throw new Error('The review was not recorded.');
  return review;
}

export class ReviewNotFoundError extends Error {
  constructor() {
    super('That review no longer exists.');
  }
}

export async function stopReview(deps: ReviewRunnerDeps, id: string): Promise<GithubReview> {
  const found = await getReview(deps.db, deps.workspaceId, id);
  if (found?.chatId) throw new BadRequestError(STOP_IN_CHAT);
  const target = await requestStop(deps.db, deps.workspaceId, id);
  if (!target) throw new ReviewNotFoundError();
  if (target.runId) await stopRun(deps.db, target.runId);
  const { rows } = await deps.db.query<{ workflow_run_id: string | null }>(
    'SELECT workflow_run_id FROM github_reviews WHERE id = $1',
    [id],
  );
  const workflowRunId = rows[0]?.workflow_run_id;
  if (workflowRunId) await settleReviewOfWorkflowRun(deps.db, workflowRunId);
  const review = await getReview(deps.db, deps.workspaceId, id);
  if (!review) throw new ReviewNotFoundError();
  return review;
}

export interface ReviewRunner {
  stop(): void;
  nudge(): void;
}

export function startReviewRunner(deps: ReviewRunnerDeps, everyMs = CHECK_EVERY_MS): ReviewRunner {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await checkReviews(deps);
    } catch (error) {
      console.error('The pull request review check failed', error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), everyMs);
  timer.unref();
  return { stop: () => clearInterval(timer), nudge: () => void tick() };
}
