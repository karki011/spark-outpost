import { findingsIn } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

const UNREAD_REPORT_STEPS = `
  SELECT ws.workflow_id, s.spark_id::text AS spark_id, s.step_id, s.state, s.note,
    s.run_id IS NOT NULL AS ran,
    ARRAY(
      SELECT jsonb_array_elements_text(step->'dependsOn')
      FROM jsonb_array_elements(w.definition->'steps') AS step
      WHERE step->>'id' = s.step_id
    ) AS depends_on
  FROM workflow_schedules ws
  JOIN workflow_triggers qt ON qt.workspace_id = ws.workspace_id
    AND qt.workflow_id = ws.workflow_id AND qt.quiet_when_clean
  JOIN LATERAL (
    SELECT w.id, w.status, w.report_message_id, w.conversation_id, w.run_id,
      w.finished_at, w.definition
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
      SELECT 1 FROM runs shown
      JOIN attention_marks m ON m.workspace_id = ws.workspace_id
        AND m.key = 'run-done:' || shown.id
      WHERE shown.conversation_id = c.id AND shown.parent_run_id IS NULL
        AND (shown.id = w.run_id OR shown.user_message_id = w.report_message_id)
    )`;

interface ReportStep {
  workflow_id: string;
  spark_id: string;
  step_id: string;
  state: string;
  note: string | null;
  ran: boolean;
  depends_on: string[];
}

function foundSomething(step: ReportStep, steps: readonly ReportStep[]): boolean {
  if (step.state === 'skipped') return false;
  const feedsAnother = steps.some(
    (other) =>
      other.workflow_id === step.workflow_id &&
      other.ran &&
      other.depends_on.includes(step.step_id),
  );
  return !feedsAnother && findingsIn(step.note).length > 0;
}

export async function unreadFindings(
  db: Queryable,
  workspaceId: string,
): Promise<Map<string, number>> {
  const { rows } = await db.query<ReportStep>(UNREAD_REPORT_STEPS, [workspaceId]);
  const checks = new Map<string, Set<string>>();
  for (const step of rows) {
    if (!foundSomething(step, rows)) continue;
    const found = checks.get(step.spark_id) ?? new Set<string>();
    checks.set(step.spark_id, found.add(step.workflow_id));
  }
  return new Map([...checks].map(([sparkId, found]) => [sparkId, found.size]));
}
