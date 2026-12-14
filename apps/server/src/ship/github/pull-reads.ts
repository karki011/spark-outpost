import { z } from 'zod';
import type { PullRequestState } from '@spark-outpost/contracts';
import { pullRequestState } from '../../tickets/pull-status.ts';
import { checkRunsState, failedCheckRuns } from './check-runs.ts';
import { GitHubApiError, repoPath, type GitHubConnection, type RepoRef } from './connection.ts';

export const GITHUB_PAGE_SIZE = 100;
const MAX_GATE_PAGES = 5;

const loginSchema = z.object({ login: z.string() }).nullable();

const listedPullSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  html_url: z.string(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean().optional(),
  user: loginSchema,
  head: z.object({ ref: z.string(), sha: z.string().min(1) }),
  base: z.object({ ref: z.string() }),
  created_at: z.string(),
  updated_at: z.string(),
});

const pullDetailSchema = listedPullSchema.extend({
  body: z.string().nullable().optional(),
  merged: z.boolean().optional(),
  merged_at: z.string().nullable().optional(),
  mergeable: z.boolean().nullable().optional(),
  mergeable_state: z.string().optional(),
  additions: z.number().int().default(0),
  deletions: z.number().int().default(0),
  changed_files: z.number().int().default(0),
  comments: z.number().int().default(0),
  review_comments: z.number().int().default(0),
});

const reviewSchema = z.object({
  id: z.number().int().optional(),
  user: loginSchema,
  state: z.string(),
  body: z.string().nullish(),
  commit_id: z.string().nullish(),
  submitted_at: z.string().nullish(),
});

const totalCount = z.number().int().nonnegative().optional();

const statusesSchema = z.object({
  total_count: totalCount,
  statuses: z.array(
    z.object({
      context: z.string(),
      state: z.enum(['error', 'failure', 'pending', 'success']),
    }),
  ),
});

const checkRunsSchema = z.object({
  total_count: totalCount,
  check_runs: z.array(
    z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() }),
  ),
});

const fileSchema = z.object({
  filename: z.string(),
  status: z.string(),
  additions: z.number().int(),
  deletions: z.number().int(),
});

const issueCommentSchema = z.object({
  id: z.number().int().optional(),
  user: loginSchema,
  body: z.string(),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  html_url: z.string().nullish(),
});

const reviewCommentSchema = issueCommentSchema.extend({
  path: z.string(),
  line: z.number().int().nullish(),
  commit_id: z.string().nullish(),
});

function commentFields(comment: z.infer<typeof issueCommentSchema>) {
  return {
    id: comment.id,
    user: login(comment.user),
    body: comment.body,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    url: comment.html_url,
  };
}

type CommitStatus = z.infer<typeof statusesSchema>['statuses'][number];
type PullDetail = z.infer<typeof pullDetailSchema>;
type Review = z.infer<typeof reviewSchema>;
export type CheckRun = z.infer<typeof checkRunsSchema>['check_runs'][number];

export type CiStatus =
  { state: 'none' | 'pending' | 'passing' } | { state: 'failing'; failing: string[] };

export interface Range {
  offset: number;
  limit: number;
}

export function ciStatus(runs: readonly CheckRun[]): CiStatus {
  const state = checkRunsState(runs);
  if (state !== 'failing') return { state };
  return { state, failing: failedCheckRuns(runs).map((run) => run.name) };
}

export function pagesCovering(range: Range): number[] {
  const first = Math.floor(range.offset / GITHUB_PAGE_SIZE) + 1;
  const last = Math.floor((range.offset + range.limit - 1) / GITHUB_PAGE_SIZE) + 1;
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

const login = (user: z.infer<typeof loginSchema>) => user?.login ?? 'ghost';

function reviewState(pull: PullDetail, reviews: Review[]): PullRequestState {
  return pullRequestState({
    url: pull.html_url,
    number: pull.number,
    draft: pull.draft ?? false,
    state: pull.state,
    merged: pull.merged ?? pull.merged_at != null,
    createdAt: pull.created_at,
    mergedAt: pull.merged_at ?? null,
    reviews: reviews.map((review) => ({ user: login(review.user), state: review.state })),
    checks: null,
    headSha: pull.head.sha,
    failedChecks: [],
  });
}

async function readRange<T>(
  connection: GitHubConnection,
  path: string,
  schema: z.ZodType<T>,
  total: number,
  range: Range,
  action: string,
): Promise<T[]> {
  if (range.offset >= total) return [];
  const pages = pagesCovering(range);
  const lists = await Promise.all(
    pages.map((pageNumber) =>
      connection.get(
        `${path}?per_page=${GITHUB_PAGE_SIZE}&page=${pageNumber}`,
        z.array(schema),
        action,
      ),
    ),
  );
  const start = range.offset - (pages[0]! - 1) * GITHUB_PAGE_SIZE;
  return lists.flat().slice(start, start + range.limit);
}

interface GatePage<T> {
  items: T[];
  total?: number | undefined;
}

async function readPages<T>(
  path: string,
  maxPages: number,
  read: (url: string) => Promise<GatePage<T>>,
) {
  const items: T[] = [];
  let expected: number | undefined;
  for (let page = 1; page <= maxPages; page++) {
    const result = await read(`${path}?per_page=${GITHUB_PAGE_SIZE}&page=${page}`);
    items.push(...result.items);
    if (expected !== undefined && expected !== result.total) break;
    expected = result.total;
    if (expected === items.length) return { items, complete: true };
    if (result.items.length < GITHUB_PAGE_SIZE) return { items, complete: expected === undefined };
  }
  return { items, complete: false };
}

async function commitStatuses(connection: GitHubConnection, commit: string, number: number) {
  try {
    return await readPages(`${commit}/status`, MAX_GATE_PAGES, async (url) => {
      const result = await connection.get(
        url,
        statusesSchema,
        `reading commit statuses of #${number}`,
      );
      return { items: result.statuses, total: result.total_count };
    });
  } catch (error) {
    if (!(error instanceof GitHubApiError) || ![403, 404].includes(error.status)) throw error;
    return { items: [], complete: false };
  }
}

function asCheck({ context, state }: CommitStatus): CheckRun {
  if (state === 'pending') return { name: context, status: 'in_progress', conclusion: null };
  return {
    name: context,
    status: 'completed',
    conclusion: state === 'success' ? 'success' : 'failure',
  };
}

async function pullBasics(
  connection: GitHubConnection,
  repo: RepoRef,
  number: number,
  detail: boolean,
) {
  const path = `${repoPath(repo)}/pulls/${number}`;
  const pull = await connection.get(path, pullDetailSchema, `reading pull request #${number}`);
  const commit = `${repoPath(repo)}/commits/${encodeURIComponent(pull.head.sha)}`;
  const pages = detail ? MAX_GATE_PAGES : 1;
  const [reviews, checks, statuses] = await Promise.all([
    readPages(`${path}/reviews`, pages, async (url) => ({
      items: await connection.get(url, z.array(reviewSchema), `reading the reviews of #${number}`),
    })),
    readPages(`${commit}/check-runs`, pages, async (url) => {
      const result = await connection.get(url, checkRunsSchema, `reading the checks of #${number}`);
      return { items: result.check_runs, total: result.total_count };
    }),
    detail ? commitStatuses(connection, commit, number) : null,
  ]);
  return { path, pull, reviews, checks, statuses };
}

function summary({ pull, reviews, checks, statuses }: Awaited<ReturnType<typeof pullBasics>>) {
  const complete = checks.complete && (statuses?.complete ?? true);
  const ci = ciStatus([...checks.items, ...(statuses?.items.map(asCheck) ?? [])]);
  return {
    number: pull.number,
    title: pull.title,
    author: login(pull.user),
    state: pull.state,
    draft: pull.draft ?? false,
    head: pull.head.ref,
    base: pull.base.ref,
    createdAt: pull.created_at,
    updatedAt: pull.updated_at,
    url: pull.html_url,
    checksComplete: checks.complete,
    reviewsComplete: reviews.complete,
    reviewState: reviewState(pull, reviews.complete ? reviews.items : []),
    ci: !complete && ci.state !== 'failing' ? { state: 'pending' as const } : ci,
    mergeable: pull.mergeable ?? null,
    mergeState: pull.mergeable_state ?? null,
  };
}

export type PullSummary = ReturnType<typeof summary>;

export async function listPulls(
  connection: GitHubConnection,
  repo: RepoRef,
  state: 'open' | 'closed' | 'all',
  limit: number,
): Promise<PullSummary[]> {
  const query = new URLSearchParams({ state, per_page: String(limit) });
  const listed = await connection.get(
    `${repoPath(repo)}/pulls?${query.toString()}`,
    z.array(listedPullSchema),
    'listing pull requests',
  );
  return Promise.all(
    listed
      .slice(0, limit)
      .map(async ({ number }) => summary(await pullBasics(connection, repo, number, false))),
  );
}

export type PullSection =
  'files' | 'reviewComments' | 'issueComments' | 'checks' | 'statuses' | 'reviews';

export async function readPull(
  connection: GitHubConnection,
  repo: RepoRef,
  number: number,
  range: Range,
  section?: PullSection,
) {
  const data = await pullBasics(connection, repo, number, true);
  const { path, pull, reviews, checks, statuses } = data;
  const issuePath = `${repoPath(repo)}/issues/${number}/comments`;
  const [files, reviewComments, issueComments] = await Promise.all([
    section && section !== 'files'
      ? []
      : readRange(
          connection,
          `${path}/files`,
          fileSchema,
          pull.changed_files,
          range,
          'reading files',
        ),
    section && section !== 'reviewComments'
      ? []
      : readRange(
          connection,
          `${path}/comments`,
          reviewCommentSchema,
          pull.review_comments,
          range,
          'reading review comments',
        ),
    section && section !== 'issueComments'
      ? []
      : readRange(
          connection,
          issuePath,
          issueCommentSchema,
          pull.comments,
          range,
          'reading comments',
        ),
  ]);
  return {
    ...summary(data),
    headSha: pull.head.sha,
    statusesComplete: statuses?.complete ?? false,
    statuses: statuses?.items ?? [],
    body: pull.body ?? '',
    merged: pull.merged ?? pull.merged_at != null,
    additions: pull.additions,
    deletions: pull.deletions,
    files: { total: pull.changed_files, items: files },
    checks: checks.items,
    reviews: reviews.items.map((review) => ({
      id: review.id,
      user: login(review.user),
      state: review.state,
      body: review.body ?? '',
      commitSha: review.commit_id,
      submittedAt: review.submitted_at,
    })),
    reviewComments: {
      total: pull.review_comments,
      items: reviewComments.map((comment) => ({
        path: comment.path,
        line: comment.line ?? null,
        ...commentFields(comment),
        commitSha: comment.commit_id,
      })),
    },
    issueComments: {
      total: pull.comments,
      items: issueComments.map(commentFields),
    },
  };
}
