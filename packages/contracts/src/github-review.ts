import { z } from 'zod';
import {
  stepRefusalSchema,
  workflowRunSourceSchema,
  workflowStepOutcomeSchema,
  workflowStepStateSchema,
} from './crew-run.ts';

export const githubPullIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}#[1-9]\d{0,9}$/);

export const githubReviewerKindSchema = z.enum(['spark', 'workflow']);
export type GithubReviewerKind = z.infer<typeof githubReviewerKindSchema>;

export const githubReviewerChoiceSchema = z.object({
  kind: githubReviewerKindSchema,
  id: z.string().min(1).max(200),
});
export type GithubReviewerChoice = z.infer<typeof githubReviewerChoiceSchema>;

export const githubRepoNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/);

export const GITHUB_REVIEW_ON_LIMIT = 10;
export const GITHUB_REVIEW_REPOS_MAX = 200;
export const REVIEW_ON_LIMIT_LINE = `${GITHUB_REVIEW_ON_LIMIT} repositories are switched on. Switch one off first.`;

export const githubReviewRepoSchema = z.object({
  repo: githubRepoNameSchema,
  on: z.boolean(),
  camp: z.string().nullable(),
});
export type GithubReviewRepo = z.infer<typeof githubReviewRepoSchema>;

export const githubReviewSettingsSchema = z.object({
  reviewer: githubReviewerChoiceSchema.nullable(),
  reviewerName: z.string().nullable(),
  autoReview: z.boolean(),
  repos: z.array(githubReviewRepoSchema),
});
export type GithubReviewSettings = z.infer<typeof githubReviewSettingsSchema>;

export const githubReviewRepoChoiceSchema = z.object({
  repo: githubRepoNameSchema,
  on: z.boolean(),
});
export type GithubReviewRepoChoice = z.infer<typeof githubReviewRepoChoiceSchema>;

export const githubReviewSettingsUpdateSchema = z.object({
  reviewer: githubReviewerChoiceSchema.nullable(),
  autoReview: z.boolean(),
  repos: z.array(githubReviewRepoChoiceSchema).max(GITHUB_REVIEW_REPOS_MAX),
});
export type GithubReviewSettingsUpdate = z.infer<typeof githubReviewSettingsUpdateSchema>;

export function repoOfPull(pull: string): string {
  const at = pull.indexOf('#');
  return at < 0 ? pull : pull.slice(0, at);
}

export function reviewRepoOn(
  repos: readonly Pick<GithubReviewRepoChoice, 'repo' | 'on'>[],
  repo: string,
): boolean {
  const key = repo.toLowerCase();
  return repos.some((entry) => entry.on && entry.repo.toLowerCase() === key);
}

const PULL_LINK =
  /^(?:https?:\/\/)?([A-Za-z0-9.-]{1,253})\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})\/pull\/([1-9]\d{0,9})(?:[/?#].*)?$/;

export interface PullLink {
  host: string;
  pull: string;
  repo: string;
  number: number;
}

export function parsePullLink(text: string): PullLink | null {
  const match = PULL_LINK.exec(text.trim());
  if (!match) return null;
  const host = match[1]!.toLowerCase();
  if (!host.includes('.')) return null;
  const repo = `${match[2]!}/${match[3]!}`;
  return { host, repo, number: Number(match[4]), pull: `${repo}#${match[4]!}` };
}

export const githubReviewStateSchema = z.enum(['queued', 'running', 'done', 'failed', 'stopped']);
export type GithubReviewState = z.infer<typeof githubReviewStateSchema>;

export const githubReviewPostKindSchema = z.enum(['comment', 'approve']);
export type GithubReviewPostKind = z.infer<typeof githubReviewPostKindSchema>;

export const githubReviewPostedSchema = z.object({
  kind: githubReviewPostKindSchema,
  url: z.string().nullable(),
  at: z.string(),
  inlineComments: z.number().int().nonnegative().nullable().default(null),
});
export type GithubReviewPosted = z.infer<typeof githubReviewPostedSchema>;

export const githubReviewStepSchema = z.object({
  stepId: z.string(),
  label: z.string(),
  state: workflowStepStateSchema,
  outcome: workflowStepOutcomeSchema.nullable(),
  notChecked: z.array(z.string()),
  refused: z.array(stepRefusalSchema),
  startedAt: z.string().nullable().default(null),
  finishedAt: z.string().nullable().default(null),
});
export type GithubReviewStep = z.infer<typeof githubReviewStepSchema>;

export const githubReviewSchema = z.object({
  id: z.string(),
  pull: z.string(),
  headSha: z.string(),
  reviewer: z.object({
    kind: githubReviewerKindSchema,
    id: z.string(),
    name: z.string(),
  }),
  state: githubReviewStateSchema,
  body: z.string().nullable(),
  error: z.string().nullable(),
  requestedAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  posted: z.array(githubReviewPostedSchema),
  costUsd: z.number().nonnegative().nullable(),
  tokens: z.number().int().nonnegative().nullable(),
  startedFrom: workflowRunSourceSchema.nullable().default(null),
  chatId: z.uuid().nullable().default(null),
  steps: z.array(githubReviewStepSchema).default([]),
  folderNote: z.string().nullable().default(null),
  workflowRunId: z.uuid().nullable().default(null),
  fromLink: z.boolean().default(false),
});
export type GithubReview = z.infer<typeof githubReviewSchema>;

export const githubReviewListSchema = z.object({
  reviews: z.array(githubReviewSchema),
});
export type GithubReviewList = z.infer<typeof githubReviewListSchema>;

export const githubReviewRequestSchema = z.object({
  pull: githubPullIdSchema.optional(),
  link: z.string().max(2000).optional(),
});
export type GithubReviewRequest = z.infer<typeof githubReviewRequestSchema>;

export const reviewFindingCountsSchema = z.object({
  critical: z.number().int().nonnegative(),
  high: z.number().int().nonnegative(),
  medium: z.number().int().nonnegative(),
  low: z.number().int().nonnegative(),
});
export type ReviewFindingCounts = z.infer<typeof reviewFindingCountsSchema>;

export const githubInboxReviewSummarySchema = z.object({
  state: githubReviewStateSchema,
  headSha: z.string(),
  stale: z.boolean(),
  posted: githubReviewPostKindSchema.nullable(),
  counts: reviewFindingCountsSchema.nullable().default(null),
  notChecked: z.number().int().nonnegative().default(0),
  outcome: workflowStepOutcomeSchema.nullable().default(null),
  step: z
    .object({ at: z.number().int().positive(), of: z.number().int().positive() })
    .nullable()
    .default(null),
});
export type GithubInboxReviewSummary = z.infer<typeof githubInboxReviewSummarySchema>;

export const githubLinkedPullSchema = z.object({
  id: z.string(),
  url: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  author: z.string(),
  headSha: z.string(),
  requestedAt: z.string(),
  projectId: z.string().nullable(),
  review: githubInboxReviewSummarySchema,
});
export type GithubLinkedPull = z.infer<typeof githubLinkedPullSchema>;

export const githubLinkedPullListSchema = z.object({ pulls: z.array(githubLinkedPullSchema) });

export const reviewActivitySchema = z.object({
  name: z.string(),
  done: z.boolean(),
  kind: z.string().nullable(),
  at: z.number().nullable(),
});
export type ReviewActivity = z.infer<typeof reviewActivitySchema>;

export const githubReviewLiveSchema = z.object({
  steps: z.array(z.object({ stepId: z.string(), activity: z.array(reviewActivitySchema) })),
  text: z.string(),
});
export type GithubReviewLive = z.infer<typeof githubReviewLiveSchema>;
