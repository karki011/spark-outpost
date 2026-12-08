import { GITHUB_REPO_PIN_LIMIT, type GithubInboxItem } from '@spark-outpost/contracts';
import { readyCounts } from './ready-model.ts';

export const PIN_LIMIT_LINE = `${GITHUB_REPO_PIN_LIMIT} repositories are pinned. Unpin one to pin this.`;
export const OTHERS_SHOWN = 6;

export interface RepoRow {
  repo: string;
  count: number;
  ready: number;
  pinned: boolean;
}

const keyOf = (repo: string) => repo.toLowerCase();

function busiestFirst(left: RepoRow, right: RepoRow): number {
  return right.count - left.count || left.repo.localeCompare(right.repo);
}

export function repoRows(
  items: readonly GithubInboxItem[],
  linked: readonly string[],
  pins: readonly string[],
): RepoRow[] {
  const ready = readyCounts(items);
  const names = new Map<string, string>();
  for (const repo of [...items.map((item) => item.repo), ...linked, ...pins]) {
    if (!names.has(keyOf(repo))) names.set(keyOf(repo), repo);
  }
  const pinned = new Set(pins.map(keyOf));
  return [...names.values()]
    .map((repo) => ({
      repo,
      count: items.filter((item) => item.repo === repo).length,
      ready: ready.get(repo) ?? 0,
      pinned: pinned.has(keyOf(repo)),
    }))
    .sort(busiestFirst);
}

export interface SideBarRepos {
  pinned: RepoRow[];
  others: RepoRow[];
  folded: number;
}

export function sideBarRepos(
  rows: readonly RepoRow[],
  pins: readonly string[],
  showAll: boolean,
  keep: string | null = null,
): SideBarRepos {
  const byKey = new Map(rows.map((row) => [keyOf(row.repo), row]));
  const pinned = pins.flatMap((pin) => byKey.get(keyOf(pin)) ?? []);
  const rest = rows.filter((row) => !row.pinned);
  const hidden = rest.slice(OTHERS_SHOWN);
  const open = showAll || hidden.some((row) => row.repo === keep);
  return {
    pinned,
    others: open ? rest : rest.slice(0, OTHERS_SHOWN),
    folded: open ? 0 : hidden.length,
  };
}

export function filterRepos(rows: readonly RepoRow[], query: string): RepoRow[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? rows.filter((row) => keyOf(row.repo).includes(wanted)) : [...rows];
}

export type PinChange = { pins: string[] } | { refused: string };

export function togglePin(pins: readonly string[], repo: string): PinChange {
  const without = pins.filter((pin) => keyOf(pin) !== keyOf(repo));
  if (without.length < pins.length) return { pins: without };
  if (pins.length >= GITHUB_REPO_PIN_LIMIT) return { refused: PIN_LIMIT_LINE };
  return { pins: [...pins, repo] };
}

export function canMovePin(pins: readonly string[], repo: string, step: -1 | 1): boolean {
  const at = pins.findIndex((pin) => keyOf(pin) === keyOf(repo));
  return at >= 0 && at + step >= 0 && at + step < pins.length;
}

export function movePin(pins: readonly string[], repo: string, step: -1 | 1): string[] {
  if (!canMovePin(pins, repo, step)) return [...pins];
  const at = pins.findIndex((pin) => keyOf(pin) === keyOf(repo));
  const next = [...pins];
  [next[at], next[at + step]] = [next[at + step]!, next[at]!];
  return next;
}
