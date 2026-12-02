import type { GithubInboxGroup, GithubInboxItem } from '@spark-outpost/contracts';
import { botSplit, GROUP_LABEL, GROUPS, sortItems } from './github-model.ts';

export type GithubView = 'all' | GithubInboxGroup;

export const SECTION_LABEL: Record<GithubInboxGroup, string> = {
  ...GROUP_LABEL,
  review_requested: 'Needs your review',
};

export const FOLDED_SECTIONS: readonly GithubInboxGroup[] = ['reviewed', 'approved'];

export interface RepoCount {
  repo: string;
  count: number;
}

export function repoCounts(items: readonly GithubInboxItem[]): RepoCount[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.repo, (counts.get(item.repo) ?? 0) + 1);
  return [...counts]
    .map(([repo, count]) => ({ repo, count }))
    .sort((left, right) => right.count - left.count || left.repo.localeCompare(right.repo));
}

function shortName(repo: string): string {
  return repo.slice(repo.indexOf('/') + 1);
}

export function repoName(repo: string, repos: readonly RepoCount[]): string {
  const name = shortName(repo);
  const shared = repos.some((other) => other.repo !== repo && shortName(other.repo) === name);
  return shared ? repo : name;
}

export function filterByRepo(
  items: readonly GithubInboxItem[],
  repo: string | null,
): GithubInboxItem[] {
  return repo ? items.filter((item) => item.repo === repo) : [...items];
}

export function inView(item: GithubInboxItem, view: GithubView): boolean {
  return view === 'all' || item.group === view;
}

export interface GroupSection {
  group: GithubInboxGroup;
  count: number;
  items: GithubInboxItem[];
  bots: GithubInboxItem[];
}

export function allSections(grouped: Record<GithubInboxGroup, GithubInboxItem[]>): GroupSection[] {
  return GROUPS.filter((group) => grouped[group].length > 0).map((group) => ({
    group,
    count: grouped[group].length,
    ...botSplit(group, sortItems(group, grouped[group])),
  }));
}

export function botsKey(group: GithubInboxGroup): string {
  return `${group}:bots`;
}

export function foldsOf(item: GithubInboxItem | undefined, sections: readonly GroupSection[]) {
  if (!item) return [];
  const section = sections.find((entry) => entry.group === item.group);
  return section?.bots.includes(item) ? [item.group, botsKey(item.group)] : [item.group];
}

export function viewCounts(items: readonly GithubInboxItem[]): Record<GithubView, number> {
  const counts: Record<GithubView, number> = {
    all: items.length,
    review_requested: 0,
    needs_fixes: 0,
    ready_to_merge: 0,
    waiting: 0,
    reviewed: 0,
    approved: 0,
  };
  for (const item of items) counts[item.group] += 1;
  return counts;
}
