import { goalFor, type PrGoals } from '@spark-outpost/contracts';
import { readReviews } from '../pr-tracking/details.ts';
import { MAX_REVIEWS } from '../pr-tracking/pages.ts';
import { GitHubApiError, type GitHubConnection } from '../ship/github/connection.ts';
import { headScore, scoreOf } from '../pr-follow-up/goals.ts';
import { z } from 'zod';
import type { PullRequestChecks } from '@spark-outpost/contracts';

const TEXT_LIMIT = 300;
const LOGIN_LIMIT = 100;
const URL_LIMIT = 500;
const PREVIEW_LIMIT = 2_000;
const LABEL_LIMIT = 10;
const MAX_RESULTS = 50;
const PAGE_SIZE = 15;
const CURSOR_LIMIT = 200;
const QUERY_LIMIT = 250;
const SAFE_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const FAILED_CONCLUSIONS = new Set(['FAILURE', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

export interface InboxRepo {
  owner: string;
  name: string;
}

export interface FoundPull {
  repo: string;
  repoId?: number | null;
  number: number;
  title: string;
  url: string;
  author: string;
  authorIsBot: boolean;
  avatars: { login: string; url: string }[];
  draft: boolean;
  updatedAt: string;
  createdAt: string;
  headRef: string;
  baseRef: string;
  labels: { name: string; color: string | null }[];
  assignees: string[];
  comments: number | null;
  bodyPreview: string;
  headSha: string;
  additions: number | null;
  deletions: number | null;
  changedFiles: number | null;
  reviewDecision: string | null;
  mergeable: string | null;
  mergeState: string | null;
  requestedReviewers: string[];
  scores?: Record<string, number>;
  moreReviews?: boolean | undefined;
  scoreUnavailable?: boolean | undefined;
  reviews: { login: string; state: string }[];
  viewerReview: string | null;
  unresolvedThreads: number | null;
  checks: PullRequestChecks | null;
  failingChecks: number;
  reviewRequested: boolean;
  reviewedByViewer: boolean;
}

interface SearchPage {
  viewer: string | null;
  pulls: FoundPull[];
  truncated: boolean;
  next: string | null;
  error: string | null;
}

const pullFields = (scores: boolean) =>
  `number title url isDraft updatedAt createdAt headRefName baseRefName headRefOid bodyText labels(first: 10) { nodes { name color } } assignees(first: 10) { nodes { login avatarUrl(size: 64) } } comments { totalCount } additions deletions changedFiles reviewDecision mergeable mergeStateStatus repository { nameWithOwner databaseId } author { __typename login avatarUrl(size: 64) } reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login avatarUrl(size: 64) } } } } latestReviews(first: 20) { ${scores ? 'pageInfo { hasNextPage }' : ''} nodes { state ${scores ? 'body commit { oid }' : ''} author { __typename login avatarUrl(size: 64) } } } viewerLatestReview { state } reviewThreads(first: 100) { nodes { isResolved } } commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) { nodes { ... on CheckRun { status conclusion } } } } } } }`;

const safeRepo = (repo: InboxRepo) => SAFE_NAME.test(repo.owner) && SAFE_NAME.test(repo.name);

export type InboxPart = 'review' | 'mine' | 'reviewed';

function filters(kind: 'review-requested' | 'author' | 'reviewed-by', since: string): string {
  const others = kind === 'reviewed-by' ? ' -author:@me' : '';
  return `is:pr is:open archived:false ${kind}:@me${others} updated:>=${since} sort:updated-desc`;
}

export function repoChunks(repos: readonly InboxRepo[], since: string): InboxRepo[][] {
  const budget = QUERY_LIMIT - filters('review-requested', since).length;
  const chunks: InboxRepo[][] = [];
  let current: InboxRepo[] = [];
  let used = 0;
  for (const repo of repos.filter(safeRepo)) {
    const size = ` repo:${repo.owner}/${repo.name}`.length;
    if (current.length > 0 && used + size > budget) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(repo);
    used += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function searchField(
  alias: InboxPart,
  search: string,
  after: string | null,
  scores: boolean,
): string {
  const fields = pullFields(scores && alias === 'mine');
  const from = after === null ? '' : `, after: ${JSON.stringify(after)}`;
  return `${alias}: search(query: ${JSON.stringify(search)}, type: ISSUE, first: ${PAGE_SIZE}${from}) { issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { ${fields} } } }`;
}

export function inboxQuery(
  repos: readonly InboxRepo[],
  since: string,
  after: string | null = null,
  scores = false,
): string {
  const scope = repos.map((repo) => ` repo:${repo.owner}/${repo.name}`).join('');
  return `query { viewer { login } ${searchField('mine', `${filters('author', since)}${scope}`, after, scores)} }`;
}

const GLOBAL_FILTER = {
  review: 'review-requested',
  reviewed: 'reviewed-by',
  mine: 'author',
} as const;

export function globalQuery(
  part: InboxPart,
  since: string,
  after: string | null = null,
  scores = false,
): string {
  const kind = GLOBAL_FILTER[part];
  return `query { viewer { login } ${searchField(part, filters(kind, since), after, scores)} }`;
}

const searchSchema = z.object({
  issueCount: z.number().int().nonnegative(),
  pageInfo: z
    .object({
      hasNextPage: z.boolean(),
      endCursor: z.string().min(1).max(CURSOR_LIMIT).nullable(),
    })
    .nullish()
    .catch(null),
  nodes: z.array(z.unknown()),
});

const inboxEnvelopeSchema = z.object({
  data: z
    .object({
      viewer: z
        .object({ login: z.string().min(1).max(LOGIN_LIMIT) })
        .nullable()
        .catch(null),
      review: searchSchema.nullish().catch(null),
      mine: searchSchema.nullish().catch(null),
      reviewed: searchSchema.nullish().catch(null),
    })
    .nullable()
    .catch(null),
  errors: z
    .array(z.object({ message: z.string() }).passthrough())
    .optional()
    .catch(undefined),
});

const count = z.number().int().nonnegative().nullable().catch(null);
const loginOf = z
  .object({
    __typename: z.string().optional(),
    login: z.string().min(1).max(LOGIN_LIMIT),
    avatarUrl: z.string().url().max(URL_LIMIT).optional().catch(undefined),
  })
  .nullable()
  .catch(null);
const nodesOf = <T extends z.ZodTypeAny>(item: T) =>
  z
    .object({
      nodes: z.array(item.nullable().catch(null)),
      pageInfo: z.object({ hasNextPage: z.boolean() }).optional(),
    })
    .nullable()
    .catch(null);

const rollupSchema = z
  .object({
    state: z.string(),
    contexts: nodesOf(
      z.object({ status: z.string().optional(), conclusion: z.string().nullable().optional() }),
    ),
  })
  .nullable()
  .catch(null);

const pullNodeSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  url: z.string().url(),
  isDraft: z.boolean().catch(false),
  updatedAt: z.string().min(1),
  createdAt: z.string().catch(''),
  headRefName: z.string().catch(''),
  baseRefName: z.string().catch(''),
  bodyText: z.string().catch(''),
  labels: nodesOf(
    z.object({
      name: z.string().min(1),
      color: z
        .string()
        .regex(/^[0-9a-fA-F]{6}$/)
        .nullable()
        .catch(null),
    }),
  ),
  assignees: nodesOf(loginOf),
  comments: z.object({ totalCount: z.number().int().nonnegative() }).nullable().catch(null),
  headRefOid: z.string().regex(/^[0-9a-f]{40,64}$/),
  additions: count,
  deletions: count,
  changedFiles: count,
  reviewDecision: z.string().nullable().catch(null),
  mergeable: z.string().nullable().catch(null),
  mergeStateStatus: z.string().nullable().catch(null),
  repository: z.object({
    nameWithOwner: z.string().regex(/^[^/\s]+\/[^/\s]+$/),
    databaseId: z.number().int().positive().nullable().optional().catch(null),
  }),
  author: z
    .object({
      __typename: z.string().optional(),
      login: z.string().min(1).max(LOGIN_LIMIT),
      avatarUrl: z.string().url().max(URL_LIMIT).optional().catch(undefined),
    })
    .nullable()
    .catch(null),
  reviewRequests: nodesOf(z.object({ requestedReviewer: loginOf })),
  latestReviews: nodesOf(
    z.object({
      state: z.string(),
      author: loginOf,
      body: z.string().nullish(),
      commit: z.object({ oid: z.string() }).nullish(),
    }),
  ),
  viewerLatestReview: z.object({ state: z.string() }).nullable().catch(null),
  reviewThreads: nodesOf(z.object({ isResolved: z.boolean() })),
  commits: nodesOf(z.object({ commit: z.object({ statusCheckRollup: rollupSchema }) })),
});

type PullNode = z.infer<typeof pullNodeSchema>;

function checksOf(state: string | undefined): PullRequestChecks | null {
  if (state === 'SUCCESS') return 'passing';
  if (state === 'FAILURE' || state === 'ERROR') return 'failing';
  if (state === 'PENDING' || state === 'EXPECTED') return 'pending';
  return null;
}

const present = <T>(values: readonly (T | null)[] | undefined): T[] =>
  (values ?? []).filter((value): value is T => value !== null);

function isBot(author: PullNode['author']): boolean {
  if (!author) return false;
  return author.__typename === 'Bot' || author.login.toLowerCase().endsWith('[bot]');
}

type Person = { login: string; avatarUrl?: string | undefined } | null | undefined;

function avatarsOf(node: PullNode): { login: string; url: string }[] {
  const people: Person[] = [
    node.author,
    ...present(node.assignees?.nodes),
    ...present(node.reviewRequests?.nodes).map((request) => request.requestedReviewer),
    ...present(node.latestReviews?.nodes).map((review) => review.author),
  ];
  return people.flatMap((person) =>
    person?.avatarUrl ? [{ login: person.login, url: person.avatarUrl }] : [],
  );
}

function toFound(node: PullNode, part: InboxPart): FoundPull {
  const rollup = present(node.commits?.nodes)[0]?.commit.statusCheckRollup ?? null;
  const checks = checksOf(rollup?.state);
  const failed = present(rollup?.contexts?.nodes).filter(
    (context) => context.conclusion != null && FAILED_CONCLUSIONS.has(context.conclusion),
  ).length;
  const threads = node.reviewThreads ? present(node.reviewThreads.nodes) : null;
  return {
    repo: node.repository.nameWithOwner,
    repoId: node.repository.databaseId ?? null,
    number: node.number,
    title: node.title.slice(0, TEXT_LIMIT),
    url: node.url,
    author: node.author?.login ?? 'ghost',
    authorIsBot: isBot(node.author),
    avatars: avatarsOf(node),
    draft: node.isDraft,
    updatedAt: node.updatedAt,
    createdAt: node.createdAt || node.updatedAt,
    headRef: node.headRefName.slice(0, TEXT_LIMIT),
    baseRef: node.baseRefName.slice(0, TEXT_LIMIT),
    labels: present(node.labels?.nodes)
      .slice(0, LABEL_LIMIT)
      .map((label) => ({ name: label.name.slice(0, LOGIN_LIMIT), color: label.color })),
    assignees: present(node.assignees?.nodes).flatMap((assignee) => assignee?.login ?? []),
    comments: node.comments?.totalCount ?? null,
    bodyPreview: node.bodyText.slice(0, PREVIEW_LIMIT),
    headSha: node.headRefOid,
    additions: node.additions,
    deletions: node.deletions,
    changedFiles: node.changedFiles,
    reviewDecision: node.reviewDecision,
    mergeable: node.mergeable,
    mergeState: node.mergeStateStatus,
    requestedReviewers: present(node.reviewRequests?.nodes).flatMap(
      (request) => request.requestedReviewer?.login ?? [],
    ),
    moreReviews: node.latestReviews?.pageInfo?.hasNextPage,
    scores: Object.fromEntries(
      present(node.latestReviews?.nodes).flatMap((r) => {
        if (
          !r.author ||
          r.commit?.oid !== node.headRefOid ||
          r.state === 'DISMISSED' ||
          r.state === 'PENDING'
        )
          return [];
        const score = scoreOf(r.body ?? '');
        const login =
          r.author.login.toLowerCase() +
          (r.author.__typename === 'Bot' && !r.author.login.endsWith('[bot]') ? '[bot]' : '');
        return score === null ? [] : [[login, score]];
      }),
    ),
    reviews: present(node.latestReviews?.nodes).flatMap((review) =>
      review.author ? [{ login: review.author.login, state: review.state }] : [],
    ),
    viewerReview: node.viewerLatestReview?.state ?? null,
    unresolvedThreads: threads ? threads.filter((thread) => !thread.isResolved).length : null,
    checks,
    failingChecks: checks === 'failing' ? Math.max(failed, 1) : failed,
    reviewRequested: part === 'review',
    reviewedByViewer: part === 'reviewed',
  };
}

function pullsIn(search: z.infer<typeof searchSchema> | null, part: InboxPart) {
  const pulls: FoundPull[] = [];
  for (const node of search?.nodes ?? []) {
    const parsed = pullNodeSchema.safeParse(node);
    if (parsed.success) pulls.push(toFound(parsed.data, part));
  }
  return pulls;
}

const truncatedSearch = (search: z.infer<typeof searchSchema> | null) =>
  search !== null && search.issueCount > search.nodes.length;

const nextCursor = (search: z.infer<typeof searchSchema> | null) =>
  search?.pageInfo?.hasNextPage ? (search.pageInfo.endCursor ?? null) : null;

export function parseInboxPage(body: unknown, part: InboxPart): SearchPage {
  const envelope = inboxEnvelopeSchema.safeParse(body);
  if (!envelope.success || !envelope.data.data) {
    const message = envelope.success ? envelope.data.errors?.[0]?.message : undefined;
    return {
      viewer: null,
      pulls: [],
      truncated: false,
      next: null,
      error: message
        ? `GitHub refused the search: ${message.slice(0, 200)}`
        : 'GitHub sent an unexpected answer to the search.',
    };
  }
  const { viewer } = envelope.data.data;
  const search = envelope.data.data[part] ?? null;
  return {
    viewer: viewer?.login ?? null,
    pulls: pullsIn(search, part),
    truncated: truncatedSearch(search),
    next: nextCursor(search),
    error: search === null ? 'GitHub left part of the search unanswered.' : null,
  };
}

const SCORE_WORKERS = 3;
export type ScoreReads = Map<string, number | null | 'failed'>;

async function completeScores(
  connection: GitHubConnection,
  pulls: FoundPull[],
  goals: PrGoals,
  reads: ScoreReads,
) {
  const queue = pulls.values();
  let paused = false;
  async function worker() {
    for (const pull of queue) {
      const required = goalFor(goals, connection.host + '/' + pull.repo, pull.number)?.score;
      if (!required || pull.scores?.[required.bot] !== undefined) continue;
      if (
        !pull.moreReviews &&
        !pull.reviews.some(
          ({ login }) =>
            login.toLowerCase() === required.bot.replace(/\[bot\]$/, '') ||
            login.toLowerCase() === required.bot,
        )
      )
        continue;
      const [owner, name] = pull.repo.split('/');
      if (!owner || !name || !safeRepo({ owner, name })) continue;
      const key = [
        connection.method,
        connection.host,
        pull.repo,
        pull.number,
        pull.headSha,
        required.bot,
      ].join('/');
      let score = reads.get(key);
      if (score === undefined) {
        if (paused) {
          pull.scoreUnavailable = true;
          continue;
        }
        try {
          const reviews = await readReviews(connection, { owner, name }, pull.number);
          score =
            reviews.length < MAX_REVIEWS ? headScore(required.bot, reviews, pull.headSha) : null;
        } catch (error) {
          if (error instanceof GitHubApiError && error.status === 429) paused = true;
          score = 'failed';
        }
        reads.set(key, score);
      }
      if (score === 'failed') pull.scoreUnavailable = true;
      else {
        delete pull.scoreUnavailable;
        if (score !== null) pull.scores = { ...pull.scores, [required.bot]: score };
      }
    }
  }
  await Promise.all(Array.from({ length: SCORE_WORKERS }, worker));
}

export async function search(
  connection: GitHubConnection,
  queryAfter: (after: string | null) => string,
  part: InboxPart,
  goals: PrGoals,
  reads: ScoreReads,
  alternates: readonly GitHubConnection[] = [],
): Promise<SearchPage> {
  const found: SearchPage = { viewer: null, pulls: [], truncated: false, next: null, error: null };
  let after: string | null = null;
  do {
    const query = queryAfter(after);
    const body = await connection.post(
      '/graphql',
      { query },
      z.unknown(),
      'searching pull requests',
    );
    const page = parseInboxPage(body, part);
    found.viewer ??= page.viewer;
    found.pulls.push(...page.pulls);
    found.error = page.error;
    after = page.next;
  } while (after !== null && found.error === null && found.pulls.length < MAX_RESULTS);
  if (part === 'mine') {
    await completeScores(connection, found.pulls, goals, reads);
    for (const alternate of alternates) {
      if (
        alternate.method === 'app' ||
        alternate.method === connection.method ||
        alternate.host !== connection.host
      )
        continue;
      const unavailable = found.pulls.filter((pull) => pull.scoreUnavailable);
      if (!unavailable.length) break;
      await completeScores(alternate, unavailable, goals, reads);
    }
  }
  found.truncated = after !== null && found.error === null;
  return found;
}
