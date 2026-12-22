import type { ThreadRow } from '@spark-outpost/contracts';

export function threadRow(
  row: Pick<ThreadRow, 'id' | 'title' | 'status'> & Partial<ThreadRow>,
): ThreadRow {
  return {
    position: 0,
    why: null,
    task: 'Build it.',
    branch: null,
    pullRequest: null,
    startedWith: {
      provider: 'claude',
      model: 'sonnet',
      effort: 'medium',
      agentMode: 'auto',
      level: 'full-auto',
    },
    ranModel: null,
    agent: { provider: null, model: null, ranModel: null },
    stackedOn: null,
    startsAfter: [],
    startedAt: row.status === 'held' ? null : '2026-12-20T10:00:00.000Z',
    report: null,
    reportedAt: null,
    ...row,
  };
}
