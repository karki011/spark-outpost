import type {
  GithubInbox,
  GithubInboxGroup,
  GithubInboxItem,
  GithubInboxWindowDays,
} from '@spark-outpost/contracts';

export const GROUPS: readonly GithubInboxGroup[] = [
  'review_requested',
  'needs_fixes',
  'ready_to_merge',
  'waiting',
  'reviewed',
  'approved',
];

export const GROUP_LABEL: Record<GithubInboxGroup, string> = {
  review_requested: 'Review requested',
  needs_fixes: 'Needs fixes',
  ready_to_merge: 'Ready to merge',
  waiting: 'Waiting on others',
  reviewed: 'Reviewed by you',
  approved: 'Approved by you',
};

export const WINDOW_CHOICES: { id: string; label: string }[] = [
  { id: '7', label: 'Last 7 days' },
  { id: '14', label: 'Last 14 days' },
  { id: '30', label: 'Last 30 days' },
];

export function windowDaysOf(id: string): GithubInboxWindowDays {
  if (id === '7') return 7;
  return id === '30' ? 30 : 14;
}

export type PrState = 'passing' | 'failing' | 'running' | 'conflict' | 'draft';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

function elapsed(iso: string, now: number): number {
  return Math.max(0, now - new Date(iso).getTime());
}

export function ageLabel(iso: string, now: number): string {
  const ms = elapsed(iso, now);
  if (ms < MINUTE) return 'now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`;
  if (ms < 5 * WEEK) return `${Math.floor(ms / DAY)} d`;
  return `${Math.floor(ms / WEEK)} w`;
}

function daysLabel(iso: string, now: number): string {
  const days = Math.floor(elapsed(iso, now) / DAY);
  if (days < 1) return 'today';
  return days === 1 ? '1 day' : `${days} days`;
}

export function isFresh(item: GithubInboxItem): boolean {
  return item.unseen || item.updatedSinceSeen;
}

export function hasUpdates(inbox: GithubInbox | undefined): boolean {
  return Boolean(inbox?.connected && inbox.items.some(isFresh));
}

export function prState(item: GithubInboxItem): PrState | null {
  if (item.draft) return 'draft';
  if (item.conflict) return 'conflict';
  if (item.checks === 'failing' || item.failingChecks > 0) return 'failing';
  if (item.checks === 'pending') return 'running';
  if (item.checks === 'passing') return 'passing';
  return null;
}

export interface FoldCounts {
  failing: number;
  conflicts: number;
}

export function foldCounts(items: readonly GithubInboxItem[]): FoldCounts {
  return {
    failing: items.filter((item) => prState(item) === 'failing').length,
    conflicts: items.filter((item) => item.conflict).length,
  };
}

export function groupItems(
  items: readonly GithubInboxItem[],
): Record<GithubInboxGroup, GithubInboxItem[]> {
  const grouped: Record<GithubInboxGroup, GithubInboxItem[]> = {
    review_requested: [],
    needs_fixes: [],
    ready_to_merge: [],
    waiting: [],
    reviewed: [],
    approved: [],
  };
  for (const item of items) grouped[item.group].push(item);
  return grouped;
}

export function defaultGroup(
  grouped: Record<GithubInboxGroup, GithubInboxItem[]>,
): GithubInboxGroup {
  return GROUPS.find((group) => grouped[group].length > 0) ?? 'review_requested';
}

function joinParts(parts: (string | null)[]): string {
  return parts.filter(Boolean).join(' · ');
}

function countPart(count: number, word: string): string | null {
  return count > 0 ? `${count} ${word}` : null;
}

export function tileLine(
  group: GithubInboxGroup,
  items: readonly GithubInboxItem[],
  now: number,
): string {
  if (items.length === 0) return 'Nothing here';
  if (group === 'review_requested') {
    const fresh = items.filter((item) => item.unseen).length;
    return fresh > 0 ? `${fresh} new` : 'All seen';
  }
  if (group === 'needs_fixes') {
    const line = joinParts([
      countPart(items.filter((item) => prState(item) === 'failing').length, 'failing'),
      countPart(items.filter((item) => item.conflict).length, 'conflict'),
      countPart(items.filter((item) => item.changesRequested).length, 'changes requested'),
    ]);
    return line || countPart(items.filter((item) => item.behind).length, 'behind') || '';
  }
  if (group === 'ready_to_merge') return 'Approved, checks pass';
  if (group === 'reviewed') return 'Not approved by you';
  if (group === 'approved') return 'Not merged yet';
  const oldest = items.reduce(
    (first, item) => (item.updatedAt < first ? item.updatedAt : first),
    items[0]!.updatedAt,
  );
  return `Oldest ${daysLabel(oldest, now)}`;
}

function byUpdated(direction: 1 | -1) {
  return (left: GithubInboxItem, right: GithubInboxItem) =>
    direction * left.updatedAt.localeCompare(right.updatedAt);
}

function rank(item: GithubInboxItem): number {
  if (item.draft) return 2;
  return isFresh(item) ? 0 : 1;
}

export function sortItems(
  group: GithubInboxGroup,
  items: readonly GithubInboxItem[],
): GithubInboxItem[] {
  const tiebreak = group === 'review_requested' ? byUpdated(1) : byUpdated(-1);
  return [...items].sort((left, right) => rank(left) - rank(right) || tiebreak(left, right));
}

export interface RepoSection {
  repo: string;
  items: GithubInboxItem[];
}

export interface ListSections {
  repos: RepoSection[];
  bots: GithubInboxItem[];
}

function byRepo(items: readonly GithubInboxItem[]): RepoSection[] {
  const sections = new Map<string, GithubInboxItem[]>();
  for (const item of items) {
    const found = sections.get(item.repo) ?? [];
    found.push(item);
    sections.set(item.repo, found);
  }
  return [...sections].map(([repo, grouped]) => ({ repo, items: grouped }));
}

export interface BotSplit {
  items: GithubInboxItem[];
  bots: GithubInboxItem[];
}

export function botSplit(group: GithubInboxGroup, sorted: readonly GithubInboxItem[]): BotSplit {
  const bots = group === 'review_requested' ? sorted.filter((item) => item.authorIsBot) : [];
  if (bots.length < 2) return { items: [...sorted], bots: [] };
  return { items: sorted.filter((item) => !item.authorIsBot), bots };
}

export function listSections(
  group: GithubInboxGroup,
  items: readonly GithubInboxItem[],
): ListSections {
  const split = botSplit(group, sortItems(group, items));
  return { repos: byRepo(split.items), bots: split.bots };
}

export function sectionOrder(sections: ListSections): GithubInboxItem[] {
  return [...sections.repos.flatMap((section) => section.items), ...sections.bots];
}

export function markSeen(
  inbox: GithubInbox | undefined,
  id: string,
  headSha: string,
): GithubInbox | undefined {
  if (!inbox) return inbox;
  return {
    ...inbox,
    items: inbox.items.map((item) =>
      item.id === id && item.headSha === headSha
        ? { ...item, unseen: false, updatedSinceSeen: false }
        : item,
    ),
  };
}

export function sizeLine(item: GithubInboxItem): string | null {
  if (item.additions === null || item.deletions === null) return null;
  const files =
    item.changedFiles === null
      ? ''
      : ` in ${item.changedFiles} ${item.changedFiles === 1 ? 'file' : 'files'}`;
  return `+${item.additions} −${item.deletions}${files}`;
}

export function checksLine(item: GithubInboxItem): string {
  if (item.checks === 'failing' || item.failingChecks > 0) {
    return item.failingChecks > 0
      ? `${item.failingChecks} failing ${item.failingChecks === 1 ? 'check' : 'checks'}`
      : 'Checks failing';
  }
  if (item.checks === 'pending') return 'Checks running';
  if (item.checks === 'passing') return 'Checks passing';
  return 'No checks';
}

export function dayLabel(iso: string, now: number): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function updatedLabel(iso: string, now: number): string {
  const age = ageLabel(iso, now);
  return age === 'now' ? 'updated just now' : `updated ${age} ago`;
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function labelColor(color: string | null): string | undefined {
  return color ? `#${color}` : undefined;
}

export function authorAvatarSrc(item: Pick<GithubInboxItem, 'url' | 'author'>): string | undefined {
  let host: string;
  try {
    host = new URL(item.url).hostname;
  } catch {
    return undefined;
  }
  const query = new URLSearchParams({ host, login: item.author });
  return `/api/github/inbox/avatar?${query.toString()}`;
}
