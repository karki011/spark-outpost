import type {
  GithubLinkedPull,
  GithubReview,
  GithubReviewPostKind,
  GithubReviewStep,
  GithubReviewState,
  GithubReviewerKind,
  WorkflowRunSource,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { matchRepo, type LinkedRepo } from '../../projects/repo-identity.ts';
import { pullKeyOf, reviewSummary, type LatestReview, type LatestStep } from './decide.ts';
import { reviewStepsOf } from './step-views.ts';

interface ReviewRow {
  id: string;
  pull_id: string;
  head_sha: string;
  reviewer_kind: GithubReviewerKind;
  reviewer_id: string;
  reviewer_name: string;
  state: GithubReviewState;
  body: string | null;
  error: string | null;
  requested_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  cost_usd: string | null;
  tokens: string | null;
  started_from: WorkflowRunSource | null;
  chat_id: string | null;
  workflow_run_id: string | null;
  folder_note: string | null;
  from_link: boolean;
}

interface PostRow {
  review_id: string;
  kind: GithubReviewPostKind;
  url: string | null;
  posted_at: Date;
  inline_comments: number | null;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

async function postsOf(db: Queryable, ids: readonly string[]): Promise<Map<string, PostRow[]>> {
  const posts = new Map<string, PostRow[]>();
  if (ids.length === 0) return posts;
  const { rows } = await db.query<PostRow>(
    `SELECT review_id, kind, url, posted_at, inline_comments FROM github_review_posts
     WHERE review_id = ANY($1::uuid[]) ORDER BY posted_at, id`,
    [ids],
  );
  for (const row of rows) posts.set(row.review_id, [...(posts.get(row.review_id) ?? []), row]);
  return posts;
}

function toReview(
  row: ReviewRow,
  posts: readonly PostRow[],
  steps: readonly GithubReviewStep[],
): GithubReview {
  return {
    id: row.id,
    pull: row.pull_id,
    headSha: row.head_sha,
    reviewer: { kind: row.reviewer_kind, id: row.reviewer_id, name: row.reviewer_name },
    state: row.state,
    body: row.body,
    error: row.error,
    requestedAt: row.requested_at.toISOString(),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    posted: posts.map((post) => ({
      kind: post.kind,
      url: post.url,
      at: post.posted_at.toISOString(),
      inlineComments: post.inline_comments,
    })),
    costUsd: row.cost_usd === null ? null : Number(row.cost_usd),
    tokens: row.tokens === null ? null : Number(row.tokens),
    startedFrom: row.started_from,
    chatId: row.chat_id,
    steps: [...steps],
    folderNote: row.folder_note,
    workflowRunId: row.workflow_run_id,
    fromLink: row.from_link,
  };
}

const REVIEW_COLUMNS = `g.id, g.pull_id, g.head_sha, g.reviewer_kind, g.reviewer_id, g.reviewer_name,
  g.state, g.body, g.error, g.requested_at, g.started_at, g.finished_at, g.cost_usd, g.tokens,
  COALESCE(w.source, CASE g.source WHEN 'auto' THEN 'github_auto' WHEN 'manual' THEN 'github_page' END)
    AS started_from,
  CASE WHEN g.source = 'elsewhere' THEN g.conversation_id END AS chat_id, g.workflow_run_id,
  g.folder_note, g.source = 'link' AS from_link`;

const runIdsOf = (rows: readonly ReviewRow[]) =>
  rows.flatMap((row) => (row.workflow_run_id ? [row.workflow_run_id] : []));

const stepsFor = (steps: Map<string, GithubReviewStep[]>, runId: string | null) =>
  (runId ? steps.get(runId) : undefined) ?? [];

const REVIEW_FROM = `github_reviews g LEFT JOIN workflow_runs w ON w.id = g.workflow_run_id`;

export async function listReviews(
  db: Queryable,
  workspaceId: string,
  pull: string,
): Promise<GithubReview[]> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT ${REVIEW_COLUMNS} FROM ${REVIEW_FROM}
     WHERE g.workspace_id = $1 AND g.pull_key = $2
     ORDER BY g.requested_at DESC, g.id`,
    [workspaceId, pullKeyOf(pull)],
  );
  const posts = await postsOf(
    db,
    rows.map((row) => row.id),
  );
  const steps = await reviewStepsOf(db, runIdsOf(rows));
  return rows.map((row) =>
    toReview(row, posts.get(row.id) ?? [], stepsFor(steps, row.workflow_run_id)),
  );
}

export async function getReview(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<GithubReview | null> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT ${REVIEW_COLUMNS} FROM ${REVIEW_FROM} WHERE g.workspace_id = $1 AND g.id = $2`,
    [workspaceId, id],
  );
  const row = rows[0];
  if (!row) return null;
  const steps = await reviewStepsOf(db, runIdsOf([row]));
  return toReview(
    row,
    (await postsOf(db, [row.id])).get(row.id) ?? [],
    stepsFor(steps, row.workflow_run_id),
  );
}

export async function latestReviews(
  db: Queryable,
  workspaceId: string,
  pulls: readonly string[],
): Promise<Map<string, LatestReview>> {
  const latest = new Map<string, LatestReview>();
  if (pulls.length === 0) return latest;
  const { rows } = await db.query<LatestRow>(
    `SELECT DISTINCT ON (pull_key) ${LATEST_COLUMNS} FROM github_reviews
     WHERE workspace_id = $1 AND pull_key = ANY($2::text[])
     ORDER BY pull_key, requested_at DESC, id`,
    [workspaceId, pulls.map(pullKeyOf)],
  );
  const found = await latestOf(db, rows);
  for (const row of rows) latest.set(row.pull_key, found.get(row.id)!);
  return latest;
}

const LATEST_COLUMNS = 'id, pull_key, state, head_sha, body, workflow_run_id';

interface LatestRow {
  id: string;
  pull_key: string;
  state: GithubReviewState;
  head_sha: string;
  body: string | null;
  workflow_run_id: string | null;
}

async function latestStepsOf(
  db: Queryable,
  runIds: readonly string[],
): Promise<Map<string, LatestStep[]>> {
  const steps = new Map<string, LatestStep[]>();
  if (runIds.length === 0) return steps;
  const { rows } = await db.query<LatestStep & { workflow_run_id: string }>(
    `SELECT workflow_run_id, state, outcome,
            COALESCE(jsonb_array_length(not_checked), 0) AS "notChecked"
     FROM workflow_run_steps WHERE workflow_run_id = ANY($1::uuid[]) ORDER BY position, step_id`,
    [runIds],
  );
  for (const { workflow_run_id: runId, ...step } of rows) {
    steps.set(runId, [...(steps.get(runId) ?? []), step]);
  }
  return steps;
}

async function latestOf(
  db: Queryable,
  rows: readonly LatestRow[],
): Promise<Map<string, LatestReview>> {
  const [posts, steps] = await Promise.all([
    postsOf(
      db,
      rows.map((row) => row.id),
    ),
    latestStepsOf(
      db,
      rows.flatMap((row) => (row.workflow_run_id ? [row.workflow_run_id] : [])),
    ),
  ]);
  return new Map(
    rows.map((row) => [
      row.id,
      {
        state: row.state,
        headSha: row.head_sha,
        posted: (posts.get(row.id) ?? []).map((post) => post.kind),
        body: row.body,
        steps: (row.workflow_run_id ? steps.get(row.workflow_run_id) : undefined) ?? [],
      },
    ]),
  );
}

interface LinkedRow extends LatestRow {
  pull_id: string;
  pull_title: string | null;
  pull_author: string | null;
  pull_url: string | null;
  pull_host: string | null;
  requested_at: Date;
}

export async function linkedPulls(
  db: Queryable,
  workspaceId: string,
  since: Date,
  linked: readonly LinkedRepo[],
): Promise<GithubLinkedPull[]> {
  const { rows } = await db.query<LinkedRow>(
    `SELECT g.id, g.pull_key, g.state, g.head_sha, g.body, g.workflow_run_id, g.pull_id,
            g.requested_at, l.pull_title, l.pull_author, l.pull_url,
            COALESCE(g.pull_host, l.pull_host) AS pull_host
     FROM (SELECT DISTINCT ON (pull_key) pull_key, pull_title, pull_author, pull_url, pull_host,
                  bool_or(source = 'link') OVER (PARTITION BY pull_key) AS had_link
           FROM github_reviews
           WHERE workspace_id = $1 AND (source = 'link' OR (state='done' AND pull_url IS NOT NULL)) AND requested_at > $2
           ORDER BY pull_key, requested_at DESC) l
     JOIN LATERAL (SELECT ${LATEST_COLUMNS}, pull_id, pull_host, requested_at FROM github_reviews
                   WHERE workspace_id = $1 AND pull_key = l.pull_key
                   ORDER BY requested_at DESC, id LIMIT 1) g ON true
     WHERE l.had_link OR g.state = 'done'
     ORDER BY g.requested_at DESC`,
    [workspaceId, since],
  );
  const found = await latestOf(db, rows);
  return rows.map((row) => {
    const [repo = '', number = '0'] = row.pull_id.split('#');
    return {
      id: row.pull_id,
      url: row.pull_url ?? '',
      repo,
      number: Number(number),
      title: row.pull_title ?? row.pull_id,
      author: row.pull_author ?? '',
      headSha: row.head_sha,
      requestedAt: row.requested_at.toISOString(),
      projectId: matchRepo(linked, { host: row.pull_host, slug: repo })?.linked.projectId ?? null,
      review: reviewSummary(found.get(row.id), row.head_sha)!,
    };
  });
}

export async function recordedPullHost(
  db: Queryable,
  workspaceId: string,
  pull: string,
): Promise<string | null> {
  const { rows } = await db.query<{ pull_host: string }>(
    `SELECT pull_host FROM github_reviews
     WHERE workspace_id = $1 AND pull_key = $2 AND pull_host IS NOT NULL
     ORDER BY requested_at DESC LIMIT 1`,
    [workspaceId, pullKeyOf(pull)],
  );
  return rows[0]?.pull_host ?? null;
}

export interface RunReview {
  id: string;
  workspaceId: string;
  pull: string;
  host: string | null;
  headSha: string;
  state: GithubReviewState;
  stopping: boolean;
}

export async function reviewForRun(db: Queryable, runId: string): Promise<RunReview | null> {
  const { rows } = await db.query<{
    id: string;
    workspace_id: string;
    pull_id: string;
    pull_host: string | null;
    head_sha: string;
    state: GithubReviewState;
    stopping: boolean;
  }>(
    `SELECT g.id, g.workspace_id, g.pull_id, g.pull_host, g.head_sha, g.state,
            g.stop_requested_at IS NOT NULL AS stopping
     FROM runs r
     JOIN workflow_runs w ON w.run_id = COALESCE(r.parent_run_id, r.id) AND w.kind = 'review'
     JOIN github_reviews g ON g.workflow_run_id = w.id
     WHERE r.id = $1`,
    [runId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    pull: row.pull_id,
    host: row.pull_host,
    headSha: row.head_sha,
    state: row.state,
    stopping: row.stopping,
  };
}

export interface ReviewJob {
  material: string;
  pull: string;
}

export async function reviewJobFor(
  db: Queryable,
  workflowRunId: string,
): Promise<ReviewJob | null> {
  const { rows } = await db.query<{ material: string | null; pull_id: string }>(
    'SELECT material, pull_id FROM github_reviews WHERE workflow_run_id = $1',
    [workflowRunId],
  );
  const row = rows[0];
  return row?.material ? { material: row.material, pull: row.pull_id } : null;
}

export async function reviewedHead(db: Queryable, workflowRunId: string): Promise<string | null> {
  const { rows } = await db.query<{ head_sha: string }>(
    'SELECT head_sha FROM github_reviews WHERE workflow_run_id = $1',
    [workflowRunId],
  );
  return rows[0]?.head_sha ?? null;
}

export async function earlierReview(
  db: Queryable,
  workspaceId: string,
  pull: string,
  reviewer: { kind: GithubReviewerKind; id: string },
  exceptId: string,
): Promise<{ headSha: string; body: string } | null> {
  const { rows } = await db.query<{ head_sha: string; body: string }>(
    `SELECT head_sha, body FROM github_reviews
     WHERE workspace_id = $1 AND pull_key = $2 AND reviewer_kind = $3 AND reviewer_id = $4
       AND state = 'done' AND body IS NOT NULL AND id <> $5
     ORDER BY finished_at DESC LIMIT 1`,
    [workspaceId, pullKeyOf(pull), reviewer.kind, reviewer.id, exceptId],
  );
  const row = rows[0];
  return row ? { headSha: row.head_sha, body: row.body } : null;
}
