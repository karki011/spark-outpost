import {
  byThreadUrgency,
  liveThreadCounts,
  shownChatTitle,
  type ConversationDetail,
  type ThreadRow,
  type ThreadStatus,
} from '@spark-outpost/contracts';

const LIVE: readonly ThreadStatus[] = ['needs_you', 'working', 'held'];

export interface BandThreads {
  live: ThreadRow[];
  ready: number;
}

export const NO_BAND_THREADS: BandThreads = { live: [], ready: 0 };

export function mayHaveThreads(detail: ConversationDetail): boolean {
  return Boolean(detail.conversation.threadCount) || (detail.threadStarts ?? []).length > 0;
}

export function bandThreads(rows: readonly ThreadRow[] | undefined): BandThreads {
  const ordered = byThreadUrgency(rows ?? []);
  return {
    live: ordered.filter((row) => LIVE.includes(row.status)),
    ready: ordered.filter((row) => row.status === 'ready_for_review').length,
  };
}

export function threadTitle(row: Pick<ThreadRow, 'title'>): string {
  return shownChatTitle(row.title);
}

export function threadsText(count: number): string {
  return count === 1 ? '1 thread' : `${count} threads`;
}

export function threadsGoingText(count: number): string {
  return `${threadsText(count)} going`;
}

export function needsCount(live: readonly ThreadRow[]): string | null {
  const counts = liveThreadCounts(live.map((row) => row.status));
  return counts.find((count) => count.status === 'needs_you')?.text ?? null;
}

export function needsNamed(live: readonly ThreadRow[]): string | null {
  const waiting = live.filter((row) => row.status === 'needs_you');
  const [only] = waiting;
  return waiting.length === 1 && only ? `${threadTitle(only)} needs you` : needsCount(live);
}

export function threadsAloud(live: readonly ThreadRow[]): string {
  if (live.length === 0) return '';
  const need = needsNamed(live);
  const going = threadsGoingText(live.length);
  return need ? `${going}. ${need}` : going;
}

export function readyText(count: number): string {
  return `${count} ready for review`;
}

export function threadAction(status: ThreadStatus): 'Answer' | 'Open' {
  return status === 'needs_you' ? 'Answer' : 'Open';
}
