import { wakeWatches } from '../watch-events.ts';
import { z } from 'zod';
import { redactText } from '../../audit/redact.ts';
import type { Queryable } from '../../persistence/db.ts';
import type { GitHubDeps } from '../../ship/github/access.ts';
import { repoPath, type GitHubConnection } from '../../ship/github/connection.ts';
import {
  earlierStepRefusal,
  editsOutsideReview,
  postRefusal,
  updateTarget,
  POST_REFUSALS,
  type InlineCommentRequest,
  type PostGrant,
  type PostRequest,
  type RecordedPost,
  type StepResult,
} from './decide.ts';
import { connectionForPull, readPullBasics, type LinkedPull } from './material.ts';
import { recordPost } from './queue.ts';
import { pullRepoOn } from './settings.ts';
import { reviewForRun, type RunReview } from './views.ts';

export const HEAD_MOVED =
  'The pull request has a newer commit than the one reviewed, so it was not approved. Spark reviews the new commit separately.';

export class PostRefusedError extends Error {}

export class PartialUpdateError extends Error {
  constructor(
    readonly reviewId: number,
    readonly edited: number,
    readonly posted: Posted,
    cause: unknown,
  ) {
    super('The review was updated, but not every inline comment', { cause });
  }
}

export interface PostInput extends PostRequest {
  body: string;
}

export interface Posted {
  pull: string;
  kind: 'comment' | 'approve';
  action: string;
  url: string | null;
  comments: number;
}

export interface FoundGrant {
  review: RunReview;
  grant: PostGrant;
}

const postedSchema = z.object({ id: z.number(), html_url: z.string().optional() });
const reviewCommentsSchema = z.array(z.object({ id: z.number() }));
const refusedSchema = z.array(z.object({ what: z.unknown(), reason: z.unknown() })).catch([]);

export async function postGrant(db: Queryable, runId: string | null): Promise<FoundGrant | null> {
  if (!runId) return null;
  const review = await reviewForRun(db, runId);
  if (!review) return null;
  const repoOn = await pullRepoOn(db, review.workspaceId, review.pull);
  return {
    review,
    grant: {
      pull: review.pull,
      state: review.state,
      stopping: review.stopping,
      mayPost: repoOn,
    },
  };
}

async function earlierSteps(
  db: Queryable,
  reviewId: string,
  runId: string | null,
): Promise<StepResult[]> {
  const { rows } = await db.query<{
    step_id: string;
    state: string;
    outcome: string | null;
    refused: unknown;
  }>(
    `SELECT s.step_id, s.state, s.outcome, s.refused
     FROM github_reviews g
     JOIN workflow_run_steps s ON s.workflow_run_id = g.workflow_run_id
     WHERE g.id = $1 AND s.run_id IS DISTINCT FROM $2
       AND s.state NOT IN ('waiting', 'running')
     ORDER BY s.position`,
    [reviewId, runId],
  );
  return rows.map((row) => ({
    stepId: row.step_id,
    state: row.state,
    outcome: row.outcome,
    refused: refusedSchema.parse(row.refused ?? []),
  }));
}

async function recordedPosts(db: Queryable, reviewId: string): Promise<RecordedPost[]> {
  const { rows } = await db.query<{ github_id: string; url: string | null }>(
    `SELECT p.github_id, p.url
     FROM github_reviews me
     JOIN github_reviews g ON g.workspace_id = me.workspace_id AND g.pull_key = me.pull_key
       AND g.reviewer_kind = me.reviewer_kind AND g.reviewer_id = me.reviewer_id
     JOIN github_review_posts p ON p.review_id = g.id
     WHERE me.id = $1 AND p.github_id IS NOT NULL
     ORDER BY p.id DESC`,
    [reviewId],
  );
  return rows.map((row) => ({ githubId: row.github_id, url: row.url }));
}

const inlineComment = (comment: InlineCommentRequest) => ({
  path: comment.path!,
  line: comment.line!,
  ...(comment.side === undefined ? {} : { side: comment.side }),
  body: redactText(comment.body),
});

interface Target {
  connection: GitHubConnection;
  linked: LinkedPull;
  pull: string;
}

async function updateReview(
  github: GitHubDeps,
  review: RunReview,
  at: Target,
  input: PostInput,
): Promise<Posted> {
  const target = updateTarget(await recordedPosts(github.db, review.id), input.reviewId);
  if ('refusal' in target) throw new PostRefusedError(target.refusal);
  const edits = input.comments ?? [];
  const reviewPath = `${at.pull}/reviews/${target.reviewId}`;
  if (edits.length > 0) {
    const inReview = await at.connection.get(
      `${reviewPath}/comments?per_page=100`,
      reviewCommentsSchema,
      'reading the review’s inline comments',
    );
    if (editsOutsideReview(edits, new Set(inReview.map((comment) => comment.id)))) {
      throw new PostRefusedError(POST_REFUSALS.notInReview);
    }
  }
  const updated = await at.connection.send(
    'PUT',
    reviewPath,
    { body: redactText(input.body) },
    postedSchema,
    'updating the earlier review',
  );
  const url = updated.html_url ?? null;
  await recordPost(github.db, review.id, { kind: 'comment', githubId: String(updated.id), url });
  const posted = (comments: number): Posted => ({
    pull: review.pull,
    kind: 'comment',
    action: 'update',
    url,
    comments,
  });
  for (const [edited, edit] of edits.entries()) {
    try {
      await at.connection.send(
        'PATCH',
        `${repoPath(at.linked.repo)}/pulls/comments/${edit.id}`,
        { body: redactText(edit.body) },
        postedSchema,
        'updating an inline review comment',
      );
    } catch (error) {
      throw new PartialUpdateError(target.reviewId, edited, posted(edited), error);
    }
  }
  return posted(edits.length);
}

async function reply(github: GitHubDeps, review: RunReview, at: Target, input: PostInput) {
  const posted = await at.connection.post(
    `${at.pull}/comments/${input.replyTo}/replies`,
    { body: redactText(input.body) },
    postedSchema,
    'replying on a review thread',
  );
  const url = posted.html_url ?? null;
  await recordPost(github.db, review.id, { kind: 'comment', githubId: String(posted.id), url });
  return { pull: review.pull, kind: 'comment' as const, action: 'reply', url, comments: 0 };
}

async function postReview(
  github: GitHubDeps,
  runId: string | null,
  review: RunReview,
  at: Target,
  input: PostInput,
): Promise<Posted> {
  const kind = input.action === 'approve' ? 'approve' : 'comment';
  if (kind === 'approve') {
    const stepRefusal = earlierStepRefusal(await earlierSteps(github.db, review.id, runId));
    if (stepRefusal) throw new PostRefusedError(stepRefusal);
    const current = await readPullBasics(at.connection, at.linked);
    if (current.head.sha !== review.headSha) throw new PostRefusedError(HEAD_MOVED);
  }
  const comments = (input.comments ?? []).map(inlineComment);
  const posted = await at.connection.send(
    'POST',
    `${at.pull}/reviews`,
    {
      commit_id: review.headSha,
      body: redactText(input.body),
      event: kind === 'approve' ? 'APPROVE' : 'COMMENT',
      ...(comments.length > 0 ? { comments } : {}),
    },
    postedSchema,
    kind === 'approve' ? 'approving the pull request' : 'posting a review comment',
  );
  const url = posted.html_url ?? null;
  await recordPost(github.db, review.id, {
    kind,
    githubId: String(posted.id),
    url,
    inlineComments: comments.length,
  });
  return { pull: review.pull, kind, action: input.action, url, comments: comments.length };
}

export async function postForReview(
  github: GitHubDeps,
  runId: string | null,
  found: FoundGrant | null,
  input: PostInput,
): Promise<Posted> {
  const refusal = postRefusal(input, found?.grant ?? null);
  if (refusal || !found) throw new PostRefusedError(refusal ?? POST_REFUSALS.notReview);
  const { review } = found;
  const { connection, linked } = await connectionForPull(github, review.pull, review.host);
  const at = { connection, linked, pull: `${repoPath(linked.repo)}/pulls/${linked.number}` };
  const posted =
    input.action === 'reply'
      ? await reply(github, review, at, input)
      : input.action === 'update'
        ? await updateReview(github, review, at, input)
        : await postReview(github, runId, review, at, input);
  const { host, owner, name } = linked.repo;
  await wakeWatches(github.db, review.workspaceId, [
    `${host}/${owner}/${name}#${linked.number}`.toLowerCase(),
  ]);
  return posted;
}
