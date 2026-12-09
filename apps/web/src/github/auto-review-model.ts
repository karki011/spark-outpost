import {
  reviewLevelFor,
  type GithubRepoReviewLevel,
  type GithubReviewLevel,
  type GithubReviewSettings,
  type GithubReviewSettingsUpdate,
  type GithubReviewerKind,
  type TeammateFace,
} from '@spark-outpost/contracts';

export interface ReviewerOption {
  kind: GithubReviewerKind;
  id: string;
  name: string;
  detail?: string;
  faces?: readonly TeammateFace[];
}

export interface ReviewerGroups {
  sparks: ReviewerOption[];
  workflows: ReviewerOption[];
}

export type AutoReviewChange =
  | { reviewer: ReviewerOption | null }
  | { defaultLevel: GithubReviewLevel }
  | { repo: string; level: GithubReviewLevel };

export const NO_REVIEWER_KEY = 'none';
export const MISSING_REVIEWER = 'Reviewer not found';
export const AUTO_NEEDS_REVIEWER =
  'Pick a Spark or workflow to review with first. Repositories can be turned on after that.';

export function reviewerKey(reviewer: { kind: GithubReviewerKind; id: string } | null): string {
  return reviewer ? `${reviewer.kind}:${reviewer.id}` : NO_REVIEWER_KEY;
}

const keyOf = (repo: string) => repo.toLowerCase();

function withRepoLevel(
  repos: readonly GithubRepoReviewLevel[],
  repo: string,
  level: GithubReviewLevel,
): GithubRepoReviewLevel[] {
  const others = repos.filter((entry) => keyOf(entry.repo) !== keyOf(repo));
  return [...others, { repo, level }];
}

export function applyChange(
  current: GithubReviewSettings,
  change: AutoReviewChange,
): GithubReviewSettings {
  if ('reviewer' in change) {
    const reviewer = change.reviewer;
    if (reviewer) {
      return {
        ...current,
        reviewer: { kind: reviewer.kind, id: reviewer.id },
        reviewerName: reviewer.name,
      };
    }
    return {
      ...current,
      reviewer: null,
      reviewerName: null,
      defaultLevel: 'off',
      repos: current.repos.map((entry) => ({ ...entry, level: 'off' })),
    };
  }
  if (!current.reviewer) return current;
  if ('defaultLevel' in change) return { ...current, defaultLevel: change.defaultLevel };
  return { ...current, repos: withRepoLevel(current.repos, change.repo, change.level) };
}

export function toUpdate(settings: GithubReviewSettings): GithubReviewSettingsUpdate {
  return {
    reviewer: settings.reviewer,
    defaultLevel: settings.defaultLevel,
    repos: settings.repos,
  };
}

export function levelsBlocked(settings: GithubReviewSettings): string | null {
  return settings.reviewer ? null : AUTO_NEEDS_REVIEWER;
}

export interface RepoLevelRow {
  repo: string;
  level: GithubReviewLevel;
  own: boolean;
  linked: boolean;
}

export function repoLevelRows(
  settings: GithubReviewSettings,
  known: readonly string[],
  linked: readonly string[],
): RepoLevelRow[] {
  const names = new Map<string, string>();
  for (const repo of [...settings.repos.map((entry) => entry.repo), ...known]) {
    if (!names.has(keyOf(repo))) names.set(keyOf(repo), repo);
  }
  const linkedKeys = new Set(linked.map(keyOf));
  return [...names.values()]
    .map((repo) => {
      const own = settings.repos.find((entry) => keyOf(entry.repo) === keyOf(repo));
      return {
        repo,
        level: reviewLevelFor(settings, repo),
        own: own !== undefined,
        linked: linkedKeys.has(keyOf(repo)),
      };
    })
    .sort((left, right) => left.repo.localeCompare(right.repo));
}

export function filterRepoRows(rows: readonly RepoLevelRow[], query: string): RepoLevelRow[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? rows.filter((row) => keyOf(row.repo).includes(wanted)) : [...rows];
}

export function reposOn(settings: GithubReviewSettings, rows: readonly RepoLevelRow[]): number {
  if (!settings.reviewer) return 0;
  return rows.filter((row) => row.level !== 'off').length;
}

export function reviewerLabel(settings: GithubReviewSettings): string | null {
  if (!settings.reviewer) return null;
  return settings.reviewerName ?? MISSING_REVIEWER;
}

export function statusLabel(
  settings: GithubReviewSettings | undefined,
  rows: readonly RepoLevelRow[],
): string {
  if (!settings?.reviewer) return 'Auto-review off';
  const on = reposOn(settings, rows);
  if (settings.defaultLevel !== 'off' && on === rows.length) return 'Auto-review on';
  if (on === 0) return settings.defaultLevel === 'off' ? 'Auto-review off' : 'Auto-review on';
  return `Auto-review in ${on} ${on === 1 ? 'repository' : 'repositories'}`;
}

export function withCurrentReviewer(
  groups: ReviewerGroups,
  settings: GithubReviewSettings | undefined,
): ReviewerGroups {
  const reviewer = settings?.reviewer;
  if (!reviewer) return groups;
  const all = [...groups.sparks, ...groups.workflows];
  if (all.some((option) => reviewerKey(option) === reviewerKey(reviewer))) return groups;
  const missing = { ...reviewer, name: reviewerLabel(settings) ?? MISSING_REVIEWER };
  return reviewer.kind === 'spark'
    ? { ...groups, sparks: [...groups.sparks, missing] }
    : { ...groups, workflows: [...groups.workflows, missing] };
}
