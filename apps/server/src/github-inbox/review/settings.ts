import {
  CREW_SLUG_PATTERN,
  GITHUB_REVIEW_ON_LIMIT,
  REVIEW_ON_LIMIT_LINE,
  repoOfPull,
  reviewRepoOn,
  type GithubReviewRepo,
  type GithubReviewRepoChoice,
  type GithubReviewSettings,
  type GithubReviewSettingsUpdate,
  type GithubReviewerChoice,
} from '@spark-outpost/contracts';
import { BadRequestError } from '../../api/validation.ts';
import { stepSparks } from '../../crew-flows/step-sparks.ts';
import type { WorkflowStore } from '../../crew-flows/workflow-store.ts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface StoredReviewSettings {
  reviewer: GithubReviewerChoice | null;
  autoReview: boolean;
  repos: GithubReviewRepoChoice[];
}

export const NO_REVIEW_SETTINGS: StoredReviewSettings = {
  reviewer: null,
  autoReview: false,
  repos: [],
};

interface SettingsRow {
  reviewer_kind: 'spark' | 'workflow' | null;
  reviewer_id: string | null;
  auto_review: boolean | null;
  repos: GithubReviewRepoChoice[];
}

const SETTINGS_SNAPSHOT = `
  SELECT s.reviewer_kind, s.reviewer_id, s.auto_review,
         COALESCE(
           (SELECT json_agg(json_build_object('repo', r.repo, 'on', r.slot IS NOT NULL)
                            ORDER BY r.repo_key)
              FROM github_review_repos r WHERE r.workspace_id = $1),
           '[]'::json
         ) AS repos
    FROM (SELECT $1::uuid AS workspace_id) w
    LEFT JOIN github_review_settings s ON s.workspace_id = w.workspace_id`;

export async function reviewSettings(
  db: Queryable,
  workspaceId: string,
): Promise<StoredReviewSettings> {
  const { rows } = await db.query<SettingsRow>(SETTINGS_SNAPSHOT, [workspaceId]);
  const row = rows[0];
  const reviewer =
    row?.reviewer_kind && row.reviewer_id ? { kind: row.reviewer_kind, id: row.reviewer_id } : null;
  return {
    reviewer,
    autoReview: reviewer !== null && row?.auto_review === true,
    repos: row?.repos ?? [],
  };
}

export async function pullRepoOn(db: Queryable, workspaceId: string, pull: string) {
  const { repos } = await reviewSettings(db, workspaceId);
  return reviewRepoOn(repos, repoOfPull(pull));
}

export async function reviewerName(
  db: Queryable,
  workspaceId: string,
  store: WorkflowStore,
  reviewer: GithubReviewerChoice,
): Promise<string | null> {
  if (reviewer.kind === 'spark') {
    if (!UUID.test(reviewer.id)) return null;
    return (await stepSparks(db, workspaceId, [reviewer.id])).get(reviewer.id)?.name ?? null;
  }
  if (!CREW_SLUG_PATTERN.test(reviewer.id)) return null;
  return (await store.read(reviewer.id))?.workflow.name ?? null;
}

interface CampRepo {
  repo: string;
  camp: string;
}

async function campRepos(db: Queryable, workspaceId: string): Promise<CampRepo[]> {
  const { rows } = await db.query<CampRepo>(
    `SELECT repo, camp FROM (
       SELECT DISTINCT ON (lower(p.repo)) p.repo, p.name AS camp, p.sort_order
       FROM projects p
       WHERE p.workspace_id = $1 AND p.repo IS NOT NULL
       ORDER BY lower(p.repo), p.sort_order NULLS LAST, lower(p.name), p.created_at
     ) found
     ORDER BY sort_order NULLS LAST, lower(camp), lower(repo)`,
    [workspaceId],
  );
  return rows;
}

export function listedRepos(
  camps: readonly CampRepo[],
  stored: readonly GithubReviewRepoChoice[],
): GithubReviewRepo[] {
  const campKeys = new Set(camps.map((entry) => entry.repo.toLowerCase()));
  return [
    ...camps.map((entry) => ({ ...entry, on: reviewRepoOn(stored, entry.repo) })),
    ...stored
      .filter((entry) => !campKeys.has(entry.repo.toLowerCase()))
      .map((entry) => ({ ...entry, camp: null })),
  ];
}

export async function settingsView(
  db: Queryable,
  workspaceId: string,
  store: WorkflowStore,
): Promise<GithubReviewSettings> {
  const [stored, camps] = await Promise.all([
    reviewSettings(db, workspaceId),
    campRepos(db, workspaceId),
  ]);
  return {
    reviewer: stored.reviewer,
    reviewerName: stored.reviewer
      ? await reviewerName(db, workspaceId, store, stored.reviewer)
      : null,
    autoReview: stored.autoReview,
    repos: listedRepos(camps, stored.repos),
  };
}

export const AUTO_NEEDS_REVIEWER = 'Pick a Spark or workflow to review with first.';

function uniqueRepos(repos: readonly GithubReviewRepoChoice[]): GithubReviewRepoChoice[] {
  const byKey = new Map<string, GithubReviewRepoChoice>();
  for (const entry of repos) byKey.set(entry.repo.toLowerCase(), entry);
  return [...byKey.values()];
}

export function checkedRepos(
  repos: readonly GithubReviewRepoChoice[],
  camps: readonly CampRepo[],
): GithubReviewRepoChoice[] {
  const campKeys = new Set(camps.map((entry) => entry.repo.toLowerCase()));
  const kept = uniqueRepos(repos).filter(
    (entry) => entry.on || !campKeys.has(entry.repo.toLowerCase()),
  );
  if (kept.filter((entry) => entry.on).length > GITHUB_REVIEW_ON_LIMIT) {
    throw new BadRequestError(REVIEW_ON_LIMIT_LINE);
  }
  return kept;
}

function slotsOf(repos: readonly GithubReviewRepoChoice[]): (number | null)[] {
  let next = 0;
  return repos.map((entry) => (entry.on ? next++ : null));
}

export async function saveReviewSettings(
  db: Db,
  workspaceId: string,
  store: WorkflowStore,
  update: GithubReviewSettingsUpdate,
): Promise<void> {
  const known = update.reviewer
    ? await reviewerName(db, workspaceId, store, update.reviewer)
    : null;
  if (update.reviewer && !known) {
    throw new BadRequestError('That Spark or workflow does not exist.');
  }
  if (!update.reviewer && update.autoReview) throw new BadRequestError(AUTO_NEEDS_REVIEWER);
  const repos = checkedRepos(update.repos, await campRepos(db, workspaceId));
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO github_review_settings (workspace_id, reviewer_kind, reviewer_id, auto_review)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (workspace_id) DO UPDATE SET
         reviewer_kind = EXCLUDED.reviewer_kind, reviewer_id = EXCLUDED.reviewer_id,
         auto_review = EXCLUDED.auto_review, updated_at = now()`,
      [workspaceId, update.reviewer?.kind ?? null, update.reviewer?.id ?? null, update.autoReview],
    );
    await client.query('DELETE FROM github_review_repos WHERE workspace_id = $1', [workspaceId]);
    if (repos.length === 0) return;
    await client.query(
      `INSERT INTO github_review_repos (workspace_id, repo_key, repo, slot)
       SELECT $1, lower(entry.repo), entry.repo, entry.slot
       FROM unnest($2::text[], $3::smallint[]) AS entry(repo, slot)`,
      [workspaceId, repos.map((entry) => entry.repo), slotsOf(repos)],
    );
  });
}
