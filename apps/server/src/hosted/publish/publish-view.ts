import type { HostedEntry, HostedPublishResult } from '@spark-outpost/contracts';
import type { HostedPublishRow } from './publish-record.ts';

export const PUBLISHING_LINE = 'Publishing…';
export const UNFINISHED_LINE =
  'Not published: publishing did not finish. The next turn tries again.';

export function safePull(row: HostedPublishRow): HostedPublishResult['pull'] {
  if (row.pullNumber === null || row.pullUrl === null) return null;
  try {
    const url = new URL(row.pullUrl);
    return url.protocol === 'https:' ? { number: row.pullNumber, url: url.toString() } : null;
  } catch {
    return null;
  }
}

export function publishEntryOf(row: HostedPublishRow, runEnded: boolean): HostedEntry {
  const unfinished = row.status === 'publishing' && runEnded;
  const result: HostedPublishResult = {
    outcome: unfinished ? 'not_published' : row.status,
    line: unfinished ? UNFINISHED_LINE : row.status === 'publishing' ? PUBLISHING_LINE : row.line,
    branch: row.branch,
    commit: row.commit,
    pull: safePull(row),
  };
  return { kind: 'publish', id: `publish-${row.runId}`, result };
}
