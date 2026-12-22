import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  type ThreadPullRequest,
  type ThreadRow,
  type ThreadStatus,
} from '@spark-outpost/contracts';

export interface ThreadGroup {
  status: ThreadStatus;
  label: string;
  rows: ThreadRow[];
}

export function threadGroups(rows: readonly ThreadRow[]): ThreadGroup[] {
  const ordered = rows.toSorted((a, b) => a.position - b.position);
  return THREAD_GROUP_ORDER.map((status) => ({
    status,
    label: THREAD_STATUS_WORDS[status],
    rows: ordered.filter((row) => row.status === status),
  }));
}

const CHECK_WORDS: Record<ThreadPullRequest['checks'], string> = {
  passing: 'checks passing',
  failing: 'checks failing',
  pending: 'checks running',
  none: 'no checks',
};

const PULL_STATE_WORDS: Record<ThreadPullRequest['state'], string | null> = {
  open: null,
  merged: 'merged',
  closed: 'closed',
};

export function pullRequestFact(pullRequest: ThreadPullRequest | null): string {
  if (!pullRequest) return 'no pull request yet';
  return PULL_STATE_WORDS[pullRequest.state] ?? CHECK_WORDS[pullRequest.checks];
}

export function placementFact(row: Pick<ThreadRow, 'stackedOn' | 'startsAfter'>): string | null {
  if (row.stackedOn) return `stacked on ${row.stackedOn.title}`;
  if (row.startsAfter.length === 0) return null;
  return `Starts after ${row.startsAfter.map((chat) => chat.title).join(', ')}`;
}

export function canStartAnyway(row: Pick<ThreadRow, 'status' | 'startedAt'>): boolean {
  return row.status === 'held' && row.startedAt === null;
}

export function settledFact(settled: ThreadRow['settled']): string | null {
  if (!settled) return null;
  if (settled.by === 'user') return 'Settled by you';
  const by = 'Settled by this chat’s agent';
  return settled.reason ? `${by} · ${settled.reason}` : by;
}

export const THREADS_FOOTER =
  'Spark never merges. Each thread publishes under its own mode and autonomy.';
