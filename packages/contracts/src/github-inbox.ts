import { z } from 'zod';
import { githubInboxReviewSummarySchema } from './github-review.ts';
import { pullRequestChecksSchema } from './ticket-development.ts';

export const githubInboxWindowDaysSchema = z.union([z.literal(7), z.literal(14), z.literal(30)]);
export type GithubInboxWindowDays = z.infer<typeof githubInboxWindowDaysSchema>;

export const githubInboxGroupSchema = z.enum([
  'review_requested',
  'needs_fixes',
  'ready_to_merge',
  'waiting',
  'reviewed',
  'approved',
]);
export type GithubInboxGroup = z.infer<typeof githubInboxGroupSchema>;

export const githubInboxTicketSchema = z.object({
  source: z.string(),
  key: z.string(),
  title: z.string().nullable(),
  status: z.string().nullable(),
  url: z.string().nullable(),
});
export type GithubInboxTicket = z.infer<typeof githubInboxTicketSchema>;

export const githubInboxLabelSchema = z.object({
  name: z.string(),
  color: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/)
    .nullable(),
});
export type GithubInboxLabel = z.infer<typeof githubInboxLabelSchema>;

export const githubReadyBlockerSchema = z.enum([
  'draft',
  'checks',
  'changes_requested',
  'threads',
  'follow_up',
  'stacked',
  'conflict',
  'behind',
  'head',
]);
export type GithubReadyBlocker = z.infer<typeof githubReadyBlockerSchema>;

export const githubInboxReadySchema = z.object({
  state: z.enum(['ready', 'almost', 'waiting']),
  blockers: z.array(githubReadyBlockerSchema),
  since: z.string().nullable(),
  checkedHeadSha: z.string().nullable(),
  checkedAt: z.string().nullable(),
  chatTitle: z.string().nullable(),
  stackedOn: z.number().int().positive().nullable(),
  followUpItems: z.number().int().nonnegative(),
});
export type GithubInboxReady = z.infer<typeof githubInboxReadySchema>;

export const githubLinkedFolderSchema = z.object({
  path: z.string(),
  missing: z.boolean(),
  clones: z.number().int().positive(),
});
export type GithubLinkedFolder = z.infer<typeof githubLinkedFolderSchema>;

export const githubInboxItemSchema = z.object({
  id: z.string(),
  url: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  author: z.string(),
  authorIsBot: z.boolean(),
  mine: z.boolean(),
  group: githubInboxGroupSchema,
  draft: z.boolean(),
  checks: pullRequestChecksSchema.nullable(),
  failingChecks: z.number().int().nonnegative(),
  conflict: z.boolean(),
  behind: z.boolean(),
  openThreads: z.number().int().nonnegative().nullable(),
  changesRequested: z.boolean(),
  approvedBy: z.array(z.string()),
  waitingOn: z.array(z.string()),
  headSha: z.string(),
  updatedAt: z.string(),
  createdAt: z.string(),
  headRef: z.string(),
  baseRef: z.string(),
  labels: z.array(githubInboxLabelSchema),
  assignees: z.array(z.string()),
  comments: z.number().int().nonnegative().nullable(),
  bodyPreview: z.string(),
  additions: z.number().int().nonnegative().nullable(),
  deletions: z.number().int().nonnegative().nullable(),
  changedFiles: z.number().int().nonnegative().nullable(),
  projectId: z.string().nullable(),
  folder: githubLinkedFolderSchema.nullable().default(null),
  conversationId: z.string().nullable(),
  ticket: githubInboxTicketSchema.nullable(),
  unseen: z.boolean(),
  updatedSinceSeen: z.boolean(),
  review: githubInboxReviewSummarySchema.nullable().optional(),
  ready: githubInboxReadySchema.nullable().optional(),
});
export type GithubInboxItem = z.infer<typeof githubInboxItemSchema>;

export const githubInboxProblemSchema = z.object({
  repo: z.string().nullable(),
  message: z.string(),
});
export type GithubInboxProblem = z.infer<typeof githubInboxProblemSchema>;

export const githubInboxSchema = z.object({
  connected: z.boolean(),
  login: z.string().nullable(),
  windowDays: githubInboxWindowDaysSchema,
  fetchedAt: z.string().nullable(),
  items: z.array(githubInboxItemSchema),
  repos: z.array(z.string()).optional(),
  problems: z.array(githubInboxProblemSchema),
});
export type GithubInbox = z.infer<typeof githubInboxSchema>;

export const githubInboxSeenRequestSchema = z.object({
  id: z.string().min(1),
  headSha: z.string().min(1),
});
export type GithubInboxSeenRequest = z.infer<typeof githubInboxSeenRequestSchema>;

export const githubInboxWindowRequestSchema = z.object({
  windowDays: githubInboxWindowDaysSchema,
});
export type GithubInboxWindowRequest = z.infer<typeof githubInboxWindowRequestSchema>;

export const githubPullFileSchema = z.object({
  path: z.string(),
  status: z.string(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
});
export type GithubPullFile = z.infer<typeof githubPullFileSchema>;

export const githubPullDetailsSchema = z.object({
  id: z.string(),
  body: z.string(),
  bodyCut: z.boolean(),
  files: z.array(githubPullFileSchema),
  filesTotal: z.number().int().nonnegative(),
});
export type GithubPullDetails = z.infer<typeof githubPullDetailsSchema>;

export const GITHUB_REPO_PIN_LIMIT = 5;

export const githubRepoSlugSchema = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);

const distinctRepos = (repos: readonly string[]) =>
  new Set(repos.map((repo) => repo.toLowerCase())).size === repos.length;

export const githubRepoPinsSchema = z.object({
  repos: z.array(githubRepoSlugSchema).max(GITHUB_REPO_PIN_LIMIT).refine(distinctRepos),
});
export type GithubRepoPins = z.infer<typeof githubRepoPinsSchema>;
