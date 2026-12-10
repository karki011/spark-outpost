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

export const githubReviewLevelSchema = z.enum(['off', 'review', 'comment', 'approve']);
export type GithubReviewLevel = z.infer<typeof githubReviewLevelSchema>;

export const githubRepoNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/);

export const githubRepoReviewLevelSchema = z.object({
  repo: githubRepoNameSchema,
  level: githubReviewLevelSchema,
});
export type GithubRepoReviewLevel = z.infer<typeof githubRepoReviewLevelSchema>;

export const GITHUB_REVIEW_REPO_LIMIT = 500;

export const githubReviewSettingsSchema = z.object({
  reviewer: githubReviewerChoiceSchema.nullable(),
  reviewerName: z.string().nullable(),
  defaultLevel: githubReviewLevelSchema,
  repos: z.array(githubRepoReviewLevelSchema),
});
export type GithubReviewSettings = z.infer<typeof githubReviewSettingsSchema>;

export const githubReviewSettingsUpdateSchema = z.object({
  reviewer: githubReviewerChoiceSchema.nullable(),
  defaultLevel: githubReviewLevelSchema,
  repos: z.array(githubRepoReviewLevelSchema).max(GITHUB_REVIEW_REPO_LIMIT),
});
export type GithubReviewSettingsUpdate = z.infer<typeof githubReviewSettingsUpdateSchema>;

const LEVEL_RANK: Record<GithubReviewLevel, number> = { off: 0, review: 1, comment: 2, approve: 3 };

export function reviewLevelAllows(level: GithubReviewLevel, at: GithubReviewLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[at];
}

export function repoOfPull(pull: string): string {
  const at = pull.indexOf('#');
  return at < 0 ? pull : pull.slice(0, at);
}

export function reviewLevelFor(
  settings: Pick<GithubReviewSettings, 'reviewer' | 'defaultLevel' | 'repos'>,
  repo: string,
): GithubReviewLevel {
  if (!settings.reviewer) return 'off';
  const key = repo.toLowerCase();
  return (
    settings.repos.find((entry) => entry.repo.toLowerCase() === key)?.level ?? settings.defaultLevel
  );
}

export const githubReviewStateSchema = z.enum(['queued', 'running', 'done', 'failed', 'stopped']);
export type GithubReviewState = z.infer<typeof githubReviewStateSchema>;

export const githubReviewPostKindSchema = z.enum(['comment', 'approve']);
export type GithubReviewPostKind = z.infer<typeof githubReviewPostKindSchema>;

export const githubReviewPostedSchema = z.object({
  kind: githubReviewPostKindSchema,
  url: z.string().nullable(),
  at: z.string(),
});
export type GithubReviewPosted = z.infer<typeof githubReviewPostedSchema>;

export const githubReviewStepSchema = z.object({
  stepId: z.string(),
  label: z.string(),
  state: workflowStepStateSchema,
  outcome: workflowStepOutcomeSchema.nullable(),
  notChecked: z.array(z.string()),
  refused: z.array(stepRefusalSchema),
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
});
export type GithubReview = z.infer<typeof githubReviewSchema>;

export const githubReviewListSchema = z.object({
  reviews: z.array(githubReviewSchema),
});
export type GithubReviewList = z.infer<typeof githubReviewListSchema>;

export const githubReviewRequestSchema = z.object({
  pull: githubPullIdSchema,
});
export type GithubReviewRequest = z.infer<typeof githubReviewRequestSchema>;

export const githubInboxReviewSummarySchema = z.object({
  state: githubReviewStateSchema,
  headSha: z.string(),
  stale: z.boolean(),
  posted: githubReviewPostKindSchema.nullable(),
});
export type GithubInboxReviewSummary = z.infer<typeof githubInboxReviewSummarySchema>;
