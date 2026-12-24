import type { GithubInbox, GithubInboxItem } from '@spark-outpost/contracts';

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

export function isFresh(item: GithubInboxItem): boolean {
  return item.unseen || item.updatedSinceSeen;
}

export function hasUpdates(inbox: GithubInbox | undefined): boolean {
  return Boolean(
    inbox?.connected && inbox.items.some((item) => !item.authorIsBot && isFresh(item)),
  );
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

export function updatedLabel(iso: string, now: number): string {
  const age = ageLabel(iso, now);
  return age === 'now' ? 'updated just now' : `updated ${age} ago`;
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
