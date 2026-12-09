import { z } from 'zod';
import { INLINE_COMMENT_LIMIT, postEvent } from '../../github-inbox/review/decide.ts';
import {
  PartialUpdateError,
  PostRefusedError,
  postForReview,
  postGrant,
  type FoundGrant,
  type PostInput,
  type Posted,
} from '../../github-inbox/review/post.ts';
import { POST_TOOL_NAME } from '../../github-inbox/review/prompt.ts';
import { gitHubDepsFor } from '../deps.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';

function audit(
  context: SparkToolContext,
  input: PostInput,
  found: FoundGrant | null,
  outcome: Record<string, unknown>,
) {
  context.scope.actions?.audit?.message('harness', {
    method: 'spark/github_review_post',
    params: {
      action: input.action,
      event: postEvent(input.action) ?? input.action.slice(0, 40),
      pull: found?.review.pull ?? input.pull ?? null,
      mayApprove: found?.grant.mayApprove ?? false,
      comments: input.comments?.length ?? 0,
      ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
      ...(input.reviewId === undefined ? {} : { reviewId: input.reviewId }),
      ...outcome,
    },
  });
}

const SUBJECTS: Record<string, string> = {
  approve: 'a pull request approval',
  update: 'an updated review comment',
};

async function sentOut(context: SparkToolContext, posted: Posted) {
  const observed = (await context.scope.observations?.labels()) ?? [];
  if (observed.length === 0) return;
  context.scope.observations?.sentOut({
    toolCallId: context.callId ?? null,
    subject: `${SUBJECTS[posted.action] ?? 'a review comment'} on ${posted.pull}`,
    target: 'GitHub',
    observed,
  });
}

async function post(input: PostInput, context: SparkToolContext) {
  const github = gitHubDepsFor(context.deps, context.scope);
  let found: FoundGrant | null = null;
  try {
    found = await postGrant(github.db, context.scope.runId);
    const posted = await postForReview(github, context.scope.runId, found, input);
    audit(context, input, found, { outcome: 'posted', url: posted.url });
    await sentOut(context, posted);
    return { outcome: 'posted', ...posted };
  } catch (error) {
    if (error instanceof PostRefusedError) {
      audit(context, input, found, { outcome: 'refused', reason: error.message });
      throw new SparkToolError(error.message);
    }
    if (error instanceof PartialUpdateError) {
      const { reviewId, edited } = error;
      audit(context, input, found, { outcome: 'failed', reviewId, edited, url: error.posted.url });
      await sentOut(context, error.posted);
      throw new SparkToolError(
        `${error.message}: review ${reviewId} has its new body and ${edited} of ${input.comments?.length ?? 0} inline comments updated. Try the update again to finish.`,
      );
    }
    audit(context, input, found, { outcome: 'failed' });
    throw error;
  }
}

const inlineComment = z.object({
  path: z.string().min(1).max(1000).optional().describe('comment, approve: the file path.'),
  line: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('comment, approve: the line in the diff at the reviewed commit.'),
  side: z
    .enum(['LEFT', 'RIGHT'])
    .optional()
    .describe('comment, approve: RIGHT (the new code, the default) or LEFT (the old).'),
  id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('update: the id of an inline comment of the review being updated.'),
  body: z.string().min(1).max(65_000).describe('Markdown text of the inline comment.'),
});

export const githubReviewPostTool = sparkTool({
  name: POST_TOOL_NAME,
  acts: true,
  needs: 'github_review_post',
  title: 'Post on the reviewed pull request',
  description:
    'Only in a pull request review run Spark started, and only while the user allows posting: posts on the pull request under review, never another one. action comment posts a review comment on the reviewed commit; approve approves it (only when the user also allows approving, only if no newer commit arrived, and never while an earlier step of this run failed or reported partial, blocked or refusals); both take optional inline comments (path, line, side). reply answers one of its review threads (replyTo: the review comment id from the material). update edits Spark’s own earlier review on this pull request instead of posting a new copy: its body, and optionally its inline comments by id; reviewId defaults to the latest review Spark posted here. GitHub can’t change a review’s kind, so update never turns a comment into an approval: to approve after an earlier comment, post a new approve and, if you like, update the old comment to point at it. Requesting changes, merging, pushing, dismissing and resolving are never possible. A post is a send off this computer.',
  input: {
    action: z.string().max(40).describe('comment, approve, reply or update.'),
    body: z.string().min(1).max(65_000).describe('Markdown text to post.'),
    replyTo: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('For reply: the id of a review comment on this pull request.'),
    reviewId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('For update: the review to edit. Defaults to the latest one Spark posted here.'),
    comments: z
      .array(inlineComment)
      .max(INLINE_COMMENT_LIMIT)
      .optional()
      .describe(
        `Inline comments, at most ${INLINE_COMMENT_LIMIT}. comment and approve: new ones (path, line, side, body). update: edits of that review's own (id, body).`,
      ),
    pull: z
      .string()
      .max(300)
      .optional()
      .describe('The pull request (owner/repo#number). Defaults to the one under review.'),
  },
  run: (args, context) => post(args, context),
});
