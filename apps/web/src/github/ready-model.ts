import type { GithubInboxItem, GithubReadyBlocker } from '@spark-outpost/contracts';
import type { GlyphName } from '../tickets/ticket-icons.tsx';
import type { RepoSection } from './github-model.ts';

export const READY_RULE = 'Checks pass, nothing unresolved, no follow-up running. Oldest first.';
export const LEAVES_NOTE =
  'This row leaves the list the moment a new commit, a failing check or a new comment arrives. Merging is yours to do on GitHub.';

export function isReady(item: GithubInboxItem): boolean {
  return item.group === 'ready_to_merge';
}

export function isAlmostReady(item: GithubInboxItem): boolean {
  return item.ready?.state === 'almost';
}

function readySince(item: GithubInboxItem): string | null {
  return item.ready?.since ?? null;
}

function oldestReadyFirst(left: GithubInboxItem, right: GithubInboxItem): number {
  const a = readySince(left);
  const b = readySince(right);
  if (a !== null && b !== null) return a.localeCompare(b);
  if (a !== null || b !== null) return a === null ? 1 : -1;
  return left.updatedAt.localeCompare(right.updatedAt);
}

export function readySections(items: readonly GithubInboxItem[]): RepoSection[] {
  const sections = new Map<string, GithubInboxItem[]>();
  for (const item of items.filter(isReady).sort(oldestReadyFirst)) {
    sections.set(item.repo, [...(sections.get(item.repo) ?? []), item]);
  }
  return [...sections].map(([repo, grouped]) => ({ repo, items: grouped }));
}

export function almostReady(items: readonly GithubInboxItem[]): GithubInboxItem[] {
  return items
    .filter(isAlmostReady)
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
}

export function readyCounts(items: readonly GithubInboxItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items.filter(isReady)) {
    counts.set(item.repo, (counts.get(item.repo) ?? 0) + 1);
  }
  return counts;
}

export function readyHeadline(count: number, repos: number): string {
  const pulls = count === 1 ? '1 pull request' : `${count} pull requests`;
  const where = repos === 1 ? '1 repository' : `${repos} repositories`;
  return `${pulls} ready to merge in ${where}`;
}

export interface ReviewWord {
  glyph: GlyphName;
  word: string;
  approved: boolean;
}

export function reviewWord(item: GithubInboxItem): ReviewWord {
  const [first, ...rest] = item.approvedBy;
  if (!first) return { glyph: 'clock', word: 'No review needed', approved: false };
  const others = rest.length > 0 ? ` +${rest.length}` : '';
  return { glyph: 'check', word: `Approved by ${first}${others}`, approved: true };
}

export interface WaitsOn {
  glyph: GlyphName;
  label: string;
  text: string;
}

function checksLabel(item: GithubInboxItem): string {
  if (item.checks === 'failing') return 'Checks failing';
  return item.checks === 'pending' ? 'Checks running' : 'No passing checks';
}

function followUpText(items: number): string {
  if (items === 0) return 'The chat’s agent is working on this pull request.';
  const what = items === 1 ? '1 follow-up item' : `${items} follow-up items`;
  return `The chat’s agent is working on ${what}.`;
}

export function waitsOn(item: GithubInboxItem, blocker: GithubReadyBlocker): WaitsOn {
  const base = item.baseRef || 'its base';
  switch (blocker) {
    case 'stacked':
      return {
        glyph: 'list',
        label: 'Stacked',
        text: item.ready?.stackedOn
          ? `Merge #${item.ready.stackedOn} first; this one builds on it.`
          : 'It builds on another open pull request.',
      };
    case 'follow_up':
      return {
        glyph: 'clock',
        label: 'Follow-up running',
        text: followUpText(item.ready?.followUpItems ?? 0),
      };
    case 'checks':
      return {
        glyph: item.checks === 'failing' ? 'x-circle' : 'clock',
        label: checksLabel(item),
        text: 'It is ready once every check passes on the newest commit.',
      };
    case 'threads':
      return { glyph: 'chat', label: 'Unresolved thread', text: 'A review thread is still open.' };
    case 'changes_requested':
      return { glyph: 'warn', label: 'Changes requested', text: 'A reviewer asked for changes.' };
    case 'draft':
      return { glyph: 'pr-draft', label: 'Draft', text: 'Mark it ready for review on GitHub.' };
    case 'conflict':
      return { glyph: 'warn', label: 'Conflict', text: `It conflicts with ${base}.` };
    case 'behind':
      return { glyph: 'clock', label: 'Behind', text: `It is behind ${base}.` };
    case 'head':
      return { glyph: 'clock', label: 'New commit', text: 'Spark is checking the newest commit.' };
  }
}

export interface ChecklistLine {
  key: string;
  label: string;
  ok: boolean;
  note: string | null;
}

export function readyChecklist(item: GithubInboxItem): ChecklistLine[] {
  const ready = item.ready;
  if (!ready) return [];
  const blocked = (...blockers: GithubReadyBlocker[]) =>
    blockers.find((blocker) => ready.blockers.includes(blocker));
  const line = (key: string, label: string, okNote: string | null, by?: GithubReadyBlocker) => ({
    key,
    label,
    ok: by === undefined,
    note: by === undefined ? okNote : waitsOn(item, by).label,
  });
  const approved = reviewWord(item);
  const lines = [
    line('checks', 'All checks pass', null, blocked('checks')),
    line('threads', 'No unresolved review threads', null, blocked('threads')),
    line(
      'review',
      'No change request',
      approved.approved ? approved.word : null,
      blocked('changes_requested'),
    ),
    line('follow_up', 'No follow-up item open', null, blocked('follow_up')),
    line(
      'base',
      `Up to date with ${item.baseRef || 'its base'}, no conflicts`,
      'GitHub: mergeable',
      blocked('conflict', 'behind'),
    ),
    line(
      'shape',
      'Not a draft, not stacked on an open pull request',
      null,
      blocked('draft', 'stacked'),
    ),
  ];
  return blocked('head')
    ? [...lines, line('head', 'Spark checked the newest commit', null, 'head')]
    : lines;
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
