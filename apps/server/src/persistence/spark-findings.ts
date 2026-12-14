import type { Queryable } from './db.ts';

const UNREAD_FINDINGS = `
  SELECT s.spark_id::text AS teammate_id, count(DISTINCT ws.workflow_id)::int AS found
  FROM workflow_schedules ws
  JOIN workflow_triggers qt ON qt.workspace_id = ws.workspace_id
    AND qt.workflow_id = ws.workflow_id AND qt.quiet_when_clean
  JOIN LATERAL (
    SELECT w.id, w.status, w.report_message_id, w.conversation_id, w.run_id,
      w.started_at, w.finished_at
    FROM workflow_runs w
    WHERE w.workspace_id = ws.workspace_id AND w.workflow_id = ws.workflow_id
      AND w.kind = 'run' AND w.source IN ('schedule', 'catch_up', 'manual')
    ORDER BY w.started_at DESC LIMIT 1
  ) w ON true
  JOIN conversations c ON c.id = w.conversation_id AND c.archived_at IS NULL AND c.kind <> 'crew'
  JOIN workflow_run_steps s ON s.workflow_run_id = w.id
  WHERE ws.workspace_id = $1 AND w.status = 'succeeded' AND w.report_message_id IS NOT NULL
    AND w.finished_at IS NOT NULL
    AND (c.seen_at IS NULL OR c.seen_at < w.finished_at)
    AND NOT EXISTS (
      SELECT 1 FROM runs later
      JOIN attention_marks m ON m.workspace_id = ws.workspace_id
        AND m.key = 'run-done:' || later.id
      WHERE later.conversation_id = c.id AND later.parent_run_id IS NULL
        AND (later.id = w.run_id OR later.created_at >= w.started_at)
    )
  GROUP BY s.spark_id`;

export async function unreadFindings(
  db: Queryable,
  workspaceId: string,
): Promise<Map<string, number>> {
  const { rows } = await db.query<{ teammate_id: string; found: number }>(UNREAD_FINDINGS, [
    workspaceId,
  ]);
  return new Map(rows.map((row) => [row.teammate_id, row.found]));
}
