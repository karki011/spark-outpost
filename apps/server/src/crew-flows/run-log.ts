import type { WorkflowRunLog, WorkflowRunLogQuery } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { assembleRuns, type RunRow } from './run-records.ts';

export const RUN_LOG_PAGE = 50;

type LogRow = RunRow & { chat_title: string | null };

export async function listRunLog(
  db: Queryable,
  workspaceId: string,
  query: WorkflowRunLogQuery,
  page = RUN_LOG_PAGE,
): Promise<WorkflowRunLog> {
  const { rows } = await db.query<LogRow>(
    `SELECT w.*, c.title AS chat_title
     FROM workflow_runs w
     LEFT JOIN conversations c ON c.id = w.conversation_id AND c.kind = 'chat'
     WHERE w.workspace_id = $1 AND w.kind = 'run'
       AND ($2::text IS NULL OR w.workflow_id = $2)
       AND ($3::text IS NULL OR w.status = $3)
       AND ($4::uuid IS NULL OR (w.started_at, w.id) < (
         SELECT b.started_at, b.id FROM workflow_runs b
         WHERE b.id = $4 AND b.workspace_id = $1))
     ORDER BY w.started_at DESC, w.id DESC LIMIT $5`,
    [workspaceId, query.workflow ?? null, query.status ?? null, query.before ?? null, page + 1],
  );
  const shown = rows.slice(0, page);
  const titles = new Map(shown.map((row) => [row.id, row.chat_title]));
  const runs = await assembleRuns(db, shown);
  return {
    rows: runs.map((run) => ({ run, chatTitle: titles.get(run.id) ?? null })),
    next: rows.length > page ? (shown.at(-1)?.id ?? null) : null,
  };
}
