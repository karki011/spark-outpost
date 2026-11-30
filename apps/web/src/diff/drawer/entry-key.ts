import type { ChangeEntry } from '@spark-outpost/contracts';

export function entryKey(entry: Pick<ChangeEntry, 'runId' | 'path' | 'repo'>): string {
  return `${entry.repo ?? ''}:${entry.runId}:${entry.path}`;
}
