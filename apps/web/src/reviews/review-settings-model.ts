import {
  GITHUB_REVIEW_ON_LIMIT,
  githubRepoNameSchema,
  type GithubReviewRepo,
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

export type SettingsChange =
  | { reviewer: ReviewerOption | null }
  | { autoReview: boolean }
  | { repo: string; on: boolean }
  | { add: string }
  | { remove: string };

export const NO_REVIEWER_KEY = 'none';
export const MISSING_REVIEWER = 'Reviewer not found';
export const NEEDS_REVIEWER = 'Choose who reviews first.';
export const ALREADY_LISTED = 'That repository is already listed.';
export const NOT_A_REPOSITORY = 'Type a repository as owner/name.';

export function reviewerKey(reviewer: { kind: GithubReviewerKind; id: string } | null): string {
  return reviewer ? `${reviewer.kind}:${reviewer.id}` : NO_REVIEWER_KEY;
}

const keyOf = (repo: string) => repo.toLowerCase();

export function onCount(settings: Pick<GithubReviewSettings, 'repos'>): number {
  return settings.repos.filter((entry) => entry.on).length;
}

export function canSwitchOn(settings: Pick<GithubReviewSettings, 'repos'>): boolean {
  return onCount(settings) < GITHUB_REVIEW_ON_LIMIT;
}

export function visibleRepos(
  repos: GithubReviewRepo[],
  initiallyOn: ReadonlySet<string>,
  search: string,
  filter: string,
): GithubReviewRepo[] {
  const terms = search.toLowerCase().trim().split(/\s+/);
  return repos
    .filter(({ repo, on }) => {
      if ((filter === 'enabled' && !on) || (filter === 'disabled' && on)) return false;
      const name = repo.toLowerCase();
      return terms.every((term) => name.includes(term));
    })
    .sort(
      (a, b) =>
        Number(initiallyOn.has(b.repo)) - Number(initiallyOn.has(a.repo)) ||
        a.repo.localeCompare(b.repo),
    );
}

const REPO_URL = /^(?:https?:\/\/)?github\.com\/([^/\s]+\/[^/\s#?]+?)(?:\.git)?\/?$/i;

export function repoToAdd(
  text: string,
  settings: Pick<GithubReviewSettings, 'repos'>,
): { repo: string } | { error: string } {
  const typed = text.trim();
  const name = REPO_URL.exec(typed)?.[1] ?? typed;
  if (!githubRepoNameSchema.safeParse(name).success) return { error: NOT_A_REPOSITORY };
  if (settings.repos.some((entry) => keyOf(entry.repo) === keyOf(name))) {
    return { error: ALREADY_LISTED };
  }
  return { repo: name };
}

function withRepo(repos: readonly GithubReviewRepo[], repo: string, on: boolean) {
  return repos.map((entry) => (keyOf(entry.repo) === keyOf(repo) ? { ...entry, on } : entry));
}

export function applyChange(
  current: GithubReviewSettings,
  change: SettingsChange,
): GithubReviewSettings {
  if ('reviewer' in change) {
    const reviewer = change.reviewer;
    if (!reviewer) return { ...current, reviewer: null, reviewerName: null, autoReview: false };
    return {
      ...current,
      reviewer: { kind: reviewer.kind, id: reviewer.id },
      reviewerName: reviewer.name,
    };
  }
  if ('autoReview' in change) {
    return current.reviewer || !change.autoReview
      ? { ...current, autoReview: change.autoReview }
      : current;
  }
  if ('add' in change) {
    return { ...current, repos: [...current.repos, { repo: change.add, on: false, camp: null }] };
  }
  if ('remove' in change) {
    return {
      ...current,
      repos: current.repos.filter(
        (entry) => entry.camp !== null || keyOf(entry.repo) !== keyOf(change.remove),
      ),
    };
  }
  if (change.on && !canSwitchOn(current)) return current;
  return { ...current, repos: withRepo(current.repos, change.repo, change.on) };
}

export function toUpdate(settings: GithubReviewSettings): GithubReviewSettingsUpdate {
  return {
    reviewer: settings.reviewer,
    autoReview: settings.autoReview,
    repos: settings.repos.map((entry) => ({ repo: entry.repo, on: entry.on })),
  };
}

export function reviewerLabel(settings: GithubReviewSettings): string | null {
  if (!settings.reviewer) return null;
  return settings.reviewerName ?? MISSING_REVIEWER;
}

export function autoLine(settings: GithubReviewSettings | undefined): string | null {
  if (!settings?.reviewer || !settings.autoReview || onCount(settings) === 0) return null;
  return `${reviewerLabel(settings)} reviews automatically`;
}

export function checkoutWord(repo: Pick<GithubReviewRepo, 'camp'> | undefined): string {
  return repo?.camp ? 'Full checkout' : 'Diff only';
}

export function repoParts(repo: string): { owner: string; name: string } {
  const at = repo.indexOf('/');
  return { owner: repo.slice(0, at + 1), name: repo.slice(at + 1) };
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
