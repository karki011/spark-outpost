import type {
  GithubInboxItem,
  GithubInboxReviewSummary,
  GithubLinkedPull,
} from '@spark-outpost/contracts';
import { ageLabel, isFresh } from './github-model.ts';
import { isAlmostReady, isReady, oldestReadyFirst } from './ready-model.ts';

export type ReviewsTab = 'review' | 'mine' | 'bots' | 'history';

export interface PullRow {
  id: string;
  repo: string;
  number: number;
  title: string;
  author: string;
  url: string;
  headSha: string;
  at: string;
  fresh: boolean;
  mine: boolean;
  diffOnly: boolean;
  projectId: string | null;
  review: GithubInboxReviewSummary | null;
  item: GithubInboxItem | null;
}

export interface RowGroup {
  key: string;
  label: string;
  rows: PullRow[];
}

export function inboxRow(item: GithubInboxItem): PullRow {
  return {
    id: item.id,
    repo: item.repo,
    number: item.number,
    title: item.title,
    author: item.author,
    url: item.url,
    headSha: item.headSha,
    at: item.updatedAt,
    fresh: isFresh(item),
    mine: item.mine,
    diffOnly: item.projectId === null,
    projectId: item.projectId,
    review: item.review ?? null,
    item,
  };
}

export function linkedRow(pull: GithubLinkedPull): PullRow {
  return {
    id: pull.id,
    repo: pull.repo,
    number: pull.number,
    title: pull.title,
    author: pull.author,
    url: pull.url,
    headSha: pull.headSha,
    at: pull.requestedAt,
    fresh: false,
    mine: false,
    diffOnly: pull.projectId === null,
    projectId: pull.projectId,
    review: pull.review,
    item: null,
  };
}

const newestFirst = (left: PullRow, right: PullRow) => right.at.localeCompare(left.at);

function group(key: string, label: string, rows: PullRow[]): RowGroup[] {
  return rows.length > 0 ? [{ key, label, rows }] : [];
}

export function toReviewGroups(
  items: readonly GithubInboxItem[],
  linked: readonly GithubLinkedPull[],
): RowGroup[] {
  const listed = new Set(items.map((item) => item.id.toLowerCase()));
  const theirs = items.filter((item) => !item.mine).map(inboxRow);
  const asked = theirs.filter((row) => row.item?.group === 'review_requested');
  const rest = theirs.filter((row) => row.item?.group !== 'review_requested');
  return [
    ...group(
      'link',
      'Reviewed from a link',
      linked
        .filter((pull) => !listed.has(pull.id.toLowerCase()))
        .map(linkedRow)
        .sort(newestFirst),
    ),
    ...group('asked', 'Review requested', asked.sort(newestFirst)),
    ...group('reviewed', 'Reviewed by you', rest.sort(newestFirst)),
  ];
}

export function mineGroups(items: readonly GithubInboxItem[]): RowGroup[] {
  const mine = items.filter((item) => item.mine);
  const rows = (wanted: (item: GithubInboxItem) => boolean) =>
    mine.filter(wanted).map(inboxRow).sort(newestFirst);
  return [
    ...group('ready', 'Ready to merge', mine.filter(isReady).sort(oldestReadyFirst).map(inboxRow)),
    ...group(
      'almost',
      'Almost ready',
      rows((item) => !isReady(item) && isAlmostReady(item)),
    ),
    ...group(
      'waiting',
      'Not ready yet',
      rows((item) => !isReady(item) && !isAlmostReady(item)),
    ),
  ];
}

export function rowCount(groups: readonly RowGroup[]): number {
  return groups.reduce((sum, entry) => sum + entry.rows.length, 0);
}

export function findRow(groups: readonly RowGroup[], id: string | null): PullRow | null {
  if (id === null) return null;
  for (const entry of groups) {
    const row = entry.rows.find((candidate) => candidate.id === id);
    if (row) return row;
  }
  return null;
}

export function queryTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function matches(row: PullRow, terms: readonly string[]): boolean {
  const text = `${row.title} ${row.repo} ${row.author} #${row.number}`.toLowerCase();
  return terms.every((term) => text.includes(term));
}

export function searchGroups(
  review: readonly RowGroup[],
  mine: readonly RowGroup[],
  terms: readonly string[],
): RowGroup[] {
  const found = (groups: readonly RowGroup[]) =>
    groups.flatMap((entry) => entry.rows).filter((row) => matches(row, terms));
  return [
    ...group('review', 'To review', found(review)),
    ...group('mine', 'Your pull requests', found(mine)),
  ];
}

export function resultsLine(count: number): string {
  return count === 1 ? '1 result' : `${count} results`;
}

export interface TextPart {
  text: string;
  hit: boolean;
}

export function highlightParts(text: string, terms: readonly string[]): TextPart[] {
  const wanted = terms.filter((term) => term.length > 0);
  if (wanted.length === 0) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const parts: TextPart[] = [];
  let at = 0;
  while (at < text.length) {
    let next = -1;
    let length = 0;
    for (const term of wanted) {
      const found = lower.indexOf(term, at);
      if (found >= 0 && (next < 0 || found < next || (found === next && term.length > length))) {
        next = found;
        length = term.length;
      }
    }
    if (next < 0) break;
    if (next > at) parts.push({ text: text.slice(at, next), hit: false });
    parts.push({ text: text.slice(next, next + length), hit: true });
    at = next + length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false });
  return parts;
}

export function rowWhere(row: PullRow): string {
  const name = row.diffOnly ? row.repo : row.repo.slice(row.repo.indexOf('/') + 1);
  return `${name} #${row.number}`;
}

export function rowMeta(row: PullRow, now: number): string[] {
  return [
    row.mine ? 'You' : row.author,
    ageLabel(row.at, now),
    ...(row.diffOnly ? ['Diff only'] : []),
  ];
}

export function searchAllUrl(query: string): string {
  return `https://github.com/search?type=pullrequests&q=${encodeURIComponent(query.trim())}`;
}
