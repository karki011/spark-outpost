import { Router } from 'express';
import { z } from 'zod';
import {
  GITHUB_REVIEW_ON_LIMIT,
  REVIEW_ON_LIMIT_LINE,
  githubPullIdSchema,
  githubReviewRequestSchema,
  githubReviewSettingsUpdateSchema,
} from '@spark-outpost/contracts';
import type { WorkflowStore } from '../crew-flows/workflow-store.ts';
import {
  ReviewNotFoundError,
  requestReviewNow,
  reviewRunnerDeps,
  stopReview,
} from '../github-inbox/review/runner.ts';
import { reviewLive } from '../github-inbox/review/live.ts';
import { saveReviewSettings, settingsView } from '../github-inbox/review/settings.ts';
import { settleRunningReviews } from '../github-inbox/review/settle.ts';
import { linkedPulls, listReviews } from '../github-inbox/review/views.ts';
import { inboxWindowDays } from '../persistence/github-inbox.ts';
import { linkedRepos } from '../projects/repo-identity.ts';
import { gitHubDepsOf, type GitHubRouteDeps } from './ship-routes.ts';
import { BadRequestError, parseBody, parseQuery } from './validation.ts';

export interface GithubReviewRouteDeps extends GitHubRouteDeps {
  fixedRunProvider?: string | undefined;
  workflows?: WorkflowStore | undefined;
  nudgeReviews?: (() => void) | undefined;
}

const listQuerySchema = z.object({ pull: githubPullIdSchema });
const reviewIdSchema = z.uuid();
const DAY_MS = 24 * 60 * 60_000;

export function githubReviewErrorStatus(
  error: unknown,
): { status: number; message: string } | null {
  return error instanceof ReviewNotFoundError ? { status: 404, message: error.message } : null;
}

export function githubReviewRoutes(routeDeps: GithubReviewRouteDeps): Router {
  const { db, workspaceId } = routeDeps;
  const deps = reviewRunnerDeps(gitHubDepsOf(routeDeps), {
    store: routeDeps.workflows,
    fixedRunProvider: routeDeps.fixedRunProvider,
  });
  const { store } = deps;
  const router = Router();

  router.get('/github/review-settings', async (_req, res) => {
    res.json(await settingsView(db, workspaceId, store));
  });

  router.put('/github/review-settings', async (req, res) => {
    const update = parseBody(githubReviewSettingsUpdateSchema, req);
    if (update.repos.filter((entry) => entry.on).length > GITHUB_REVIEW_ON_LIMIT) {
      throw new BadRequestError(REVIEW_ON_LIMIT_LINE);
    }
    await saveReviewSettings(db, workspaceId, store, update);
    routeDeps.nudgeReviews?.();
    res.json(await settingsView(db, workspaceId, store));
  });

  router.get('/github/reviews/linked', async (_req, res) => {
    const days = await inboxWindowDays(db, workspaceId);
    const since = new Date(deps.now().getTime() - days * DAY_MS);
    await settleRunningReviews(db, workspaceId, deps.now(), Number.POSITIVE_INFINITY);
    const linked = await linkedRepos({ db, workspaceId }).catch(() => []);
    res.json({ pulls: await linkedPulls(db, workspaceId, since, linked) });
  });

  router.get('/github/reviews/:id/live', async (req, res) => {
    const id = reviewIdSchema.safeParse(req.params.id);
    if (!id.success) throw new BadRequestError('Invalid review id.');
    res.json(await reviewLive(db, workspaceId, id.data));
  });

  router.get('/github/reviews', async (req, res) => {
    const { pull } = parseQuery(listQuerySchema, req);
    await settleRunningReviews(db, workspaceId, deps.now(), Number.POSITIVE_INFINITY);
    res.json({ reviews: await listReviews(db, workspaceId, pull) });
  });

  router.post('/github/reviews', async (req, res) => {
    const review = await requestReviewNow(deps, parseBody(githubReviewRequestSchema, req));
    routeDeps.nudgeReviews?.();
    res.status(201).json(review);
  });

  router.post('/github/reviews/:id/stop', async (req, res) => {
    const id = reviewIdSchema.safeParse(req.params.id);
    if (!id.success) throw new BadRequestError('Invalid review id.');
    res.json(await stopReview(deps, id.data));
  });

  return router;
}
