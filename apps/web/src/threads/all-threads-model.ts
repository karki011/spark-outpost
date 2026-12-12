import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  type CampThreadRow,
  type ThreadStatus,
} from '@spark-outpost/contracts';

export interface CampThreadGroup {
  status: ThreadStatus;
  label: string;
  rows: CampThreadRow[];
}

export function campThreadGroups(rows: readonly CampThreadRow[]): CampThreadGroup[] {
  return THREAD_GROUP_ORDER.flatMap((status) => {
    const shown = rows.filter((row) => row.status === status);
    return shown.length > 0 ? [{ status, label: THREAD_STATUS_WORDS[status], rows: shown }] : [];
  });
}

export function countBy<K extends string>(
  rows: readonly CampThreadRow[],
  key: (row: CampThreadRow) => K,
): Map<K, number> {
  const counts = new Map<K, number>();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return counts;
}

export function threadCountText(count: number): string {
  return count === 1 ? '1 thread' : `${count} threads`;
}
