import type { AnalyticsWindow } from '@spark-outpost/contracts';
import type { PullWork } from '../analytics/delivery.ts';
import type { Queryable } from './db.ts';
import { inWindow, windowParams } from './analytics-window.ts';
import { TYPED_RUN } from './chat-reviews.ts';

interface PullWorkRow {
  conversation_id: string;
  repo: string;
  number: number;
  title: string | null;
  url: string;
  opened_at: Date;
  merged_at: Date;
  in_window: boolean;
  started_at: Date | null;
  cost_usd: number | null;
  unpriced_runs: number;
}

export async function mergedPullWork(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
): Promise<PullWork[]> {
  const { rows } = await db.query<PullWorkRow>(
    `WITH own AS (
       SELECT w.*, ${inWindow('w.merged_at')} AS in_window FROM pr_watches w
       WHERE w.workspace_id = $1 AND w.pr_state = 'merged'
         AND w.opened_via NOT IN ('adopted', 'linked')
     ), merged AS (
       SELECT own.*, lag(merged_at) OVER (
         PARTITION BY conversation_id ORDER BY merged_at, id) AS previous_merge
       FROM own
       WHERE conversation_id IN (SELECT conversation_id FROM own WHERE in_window)
     )
     SELECT m.conversation_id, m.owner || '/' || m.repo AS repo, m.number, m.title, m.url,
       COALESCE(m.pull_created_at, m.created_at) AS opened_at, m.merged_at, m.in_window,
       work.cost_usd, work.unpriced_runs, first.started_at
     FROM merged m CROSS JOIN LATERAL (
       SELECT sum(r.cost_usd)::float8 AS cost_usd,
         count(*) FILTER (WHERE r.cost_usd IS NULL AND r.status = 'succeeded'
           AND NOT EXISTS (SELECT 1 FROM runs ch WHERE ch.parent_run_id = r.id))::int
           AS unpriced_runs
       FROM runs r
       WHERE r.conversation_id = m.conversation_id AND r.created_at <= m.merged_at
         AND (m.previous_merge IS NULL OR r.created_at > m.previous_merge)
     ) work CROSS JOIN LATERAL (
       SELECT min(r.created_at) AS started_at FROM runs r
       WHERE r.conversation_id = m.conversation_id AND r.created_at <= m.merged_at
         AND r.parent_run_id IS NULL AND r.role IS DISTINCT FROM 'digest' AND ${TYPED_RUN}
         AND r.created_at > COALESCE((
           SELECT max(earlier.merged_at) FROM own earlier
           WHERE earlier.conversation_id = m.conversation_id
             AND earlier.merged_at < COALESCE(m.pull_created_at, m.created_at)
         ), '-infinity'::timestamptz)
     ) first
     ORDER BY m.conversation_id, m.merged_at, m.id`,
    windowParams(workspaceId, window),
  );
  return rows.map((row) => ({
    conversationId: row.conversation_id,
    repo: row.repo,
    number: row.number,
    title: row.title,
    url: row.url,
    openedAt: row.opened_at,
    mergedAt: row.merged_at,
    inWindow: row.in_window,
    startedAt: row.started_at,
    costUsd: row.cost_usd,
    unpricedRuns: row.unpriced_runs,
  }));
}
