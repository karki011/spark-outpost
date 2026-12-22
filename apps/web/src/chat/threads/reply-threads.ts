import {
  byThreadUrgency,
  shownChatTitle,
  type ThreadRow,
  type ThreadsStart,
} from '@spark-outpost/contracts';

export type StartedThread = ThreadsStart['threads'][number];

export interface ReplyThread {
  id: string;
  title: string;
  row: ThreadRow | null;
}

export function replyThreads(
  started: readonly StartedThread[],
  rows: readonly ThreadRow[] | undefined,
): ReplyThread[] {
  const ids = new Set(started.map((thread) => thread.id));
  const known = byThreadUrgency((rows ?? []).filter((row) => ids.has(row.id)));
  const knownIds = new Set(known.map((row) => row.id));
  return [
    ...known.map((row) => ({ id: row.id, title: shownChatTitle(row.title), row })),
    ...started
      .filter((thread) => !knownIds.has(thread.id))
      .map((thread) => ({ id: thread.id, title: shownChatTitle(thread.title), row: null })),
  ];
}

export function heldLine(
  started: readonly StartedThread[],
  shown: readonly ReplyThread[],
): string | null {
  const heldAtStart = new Set(started.filter((thread) => thread.held).map((thread) => thread.id));
  const held = shown.filter(({ id, row }) =>
    row === null ? heldAtStart.has(id) : row.status === 'held',
  );
  if (held.length === 0) return null;
  return `Held until what they wait for has reported: ${held.map((thread) => thread.title).join(', ')}`;
}
