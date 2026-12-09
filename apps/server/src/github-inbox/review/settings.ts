import {
  CREW_SLUG_PATTERN,
  repoOfPull,
  reviewLevelFor,
  type GithubRepoReviewLevel,
  type GithubReviewLevel,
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
  defaultLevel: GithubReviewLevel;
  repos: GithubRepoReviewLevel[];
}

export const NO_REVIEW_SETTINGS: StoredReviewSettings = {
  reviewer: null,
  defaultLevel: 'off',
  repos: [],
};

interface SettingsRow {
  reviewer_kind: 'spark' | 'workflow' | null;
  reviewer_id: string | null;
  default_level: GithubReviewLevel;
}

export async function reviewSettings(
  db: Queryable,
  workspaceId: string,
): Promise<StoredReviewSettings> {
  const [settings, repos] = await Promise.all([
    db.query<SettingsRow>('SELECT * FROM github_review_settings WHERE workspace_id = $1', [
      workspaceId,
    ]),
    db.query<GithubRepoReviewLevel>(
      'SELECT repo, level FROM github_review_repos WHERE workspace_id = $1 ORDER BY repo_key',
      [workspaceId],
    ),
  ]);
  const row = settings.rows[0];
  return {
    reviewer:
      row?.reviewer_kind && row.reviewer_id
        ? { kind: row.reviewer_kind, id: row.reviewer_id }
        : null,
    defaultLevel: row?.default_level ?? 'off',
    repos: repos.rows,
  };
}

export async function pullReviewLevel(
  db: Queryable,
  workspaceId: string,
  pull: string,
): Promise<GithubReviewLevel> {
  return reviewLevelFor(await reviewSettings(db, workspaceId), repoOfPull(pull));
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

export async function settingsView(
  db: Queryable,
  workspaceId: string,
  store: WorkflowStore,
): Promise<GithubReviewSettings> {
  const stored = await reviewSettings(db, workspaceId);
  return {
    ...stored,
    reviewerName: stored.reviewer
      ? await reviewerName(db, workspaceId, store, stored.reviewer)
      : null,
  };
}

export const LEVEL_NEEDS_REVIEWER = 'Pick a Spark or workflow to review with first.';

function anyOn(update: GithubReviewSettingsUpdate): boolean {
  return update.defaultLevel !== 'off' || update.repos.some((entry) => entry.level !== 'off');
}

function uniqueRepos(repos: readonly GithubRepoReviewLevel[]): GithubRepoReviewLevel[] {
  const byKey = new Map<string, GithubRepoReviewLevel>();
  for (const entry of repos) byKey.set(entry.repo.toLowerCase(), entry);
  return [...byKey.values()];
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
  if (!update.reviewer && anyOn(update)) throw new BadRequestError(LEVEL_NEEDS_REVIEWER);
  const repos = uniqueRepos(update.repos);
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO github_review_settings (workspace_id, reviewer_kind, reviewer_id, default_level)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (workspace_id) DO UPDATE SET
         reviewer_kind = EXCLUDED.reviewer_kind, reviewer_id = EXCLUDED.reviewer_id,
         default_level = EXCLUDED.default_level, updated_at = now()`,
      [
        workspaceId,
        update.reviewer?.kind ?? null,
        update.reviewer?.id ?? null,
        update.defaultLevel,
      ],
    );
    await client.query('DELETE FROM github_review_repos WHERE workspace_id = $1', [workspaceId]);
    if (repos.length === 0) return;
    await client.query(
      `INSERT INTO github_review_repos (workspace_id, repo_key, repo, level)
       SELECT $1, lower(entry.repo), entry.repo, entry.level
       FROM unnest($2::text[], $3::text[]) AS entry(repo, level)`,
      [workspaceId, repos.map((entry) => entry.repo), repos.map((entry) => entry.level)],
    );
  });
}
