import { createHash } from 'node:crypto';
import type { WorkflowRunLog, WorkflowRunLogQuery } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { assembleRuns, type RunRow } from './run-records.ts';

export const RUN_LOG_PAGE = 50;

type LogRow = RunRow & {
  chat_title: string | null;
  launch_project: string | null;
  launch_branch: string | null;
};

export async function listRunLog(
  db: Queryable,
  workspaceId: string,
  query: WorkflowRunLogQuery,
  page = RUN_LOG_PAGE,
  remote = false,
): Promise<WorkflowRunLog> {
  const { rows } = await db.query<LogRow>(
    `SELECT w.*, c.title AS chat_title
     FROM workflow_runs w
     LEFT JOIN conversations c ON c.id = w.conversation_id AND c.kind = 'chat' AND c.workspace_id = w.workspace_id
     WHERE w.workspace_id = $1 AND (NOT $6::boolean OR w.kind <> 'review')
       AND ($7::text IS NULL OR w.kind = $7)
       AND ($8::text IS NULL OR w.source = $8)
       AND ($9::uuid IS NULL OR EXISTS (
         SELECT 1 FROM workflow_run_steps s WHERE s.workflow_run_id = w.id AND s.spark_id = $9))
       AND ($10::text IS NULL OR strpos(lower(concat_ws(' ', w.workflow_name, w.workflow_id,
         w.pull_id, c.title, w.launch_project, w.launch_branch)), lower($10)) > 0)
       AND ($2::text IS NULL OR w.workflow_id = $2)
       AND ($3::text IS NULL OR w.status = $3)
       AND ($4::uuid IS NULL OR (w.started_at, w.id) < (
         SELECT b.started_at, b.id FROM workflow_runs b
         WHERE b.id = $4 AND b.workspace_id = $1))
     ORDER BY w.started_at DESC, w.id DESC LIMIT $5`,
    [
      workspaceId,
      query.workflow ?? null,
      query.status ?? null,
      query.before ?? null,
      page + 1,
      remote,
      query.kind ?? null,
      query.source ?? null,
      query.sparkId ?? null,
      query.q || null,
    ],
  );
  const shown = rows.slice(0, page);
  const runs = await assembleRuns(db, shown);
  return {
    rows: runs.map((run, index) => {
      const row = shown[index]!;
      return {
        run,
        chatTitle: row.chat_title,
        projectName: row.launch_project,
        branch: row.launch_branch,
        definitionHash: createHash('sha256').update(JSON.stringify(row.definition)).digest('hex'),
      };
    }),
    next: rows.length > page ? (shown.at(-1)?.id ?? null) : null,
  };
}
