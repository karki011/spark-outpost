import {
  threadReviewerSchema,
  threadStartedWithSchema,
  type ThreadReviewer,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { runChanges } from '../../projects/run-changes.ts';

export interface CheckContext {
  workspaceId: string;
  title: string;
  task: string;
  enabled: boolean;
  chosen: ThreadReviewer | null;
  provider: string;
  model: string | null;
  projectId: string | null;
  root: string | null;
  snapshot: string | null;
  base: string | null;
  changedCode: boolean;
}

interface ContextRow {
  workspace_id: string;
  title: string;
  task: string;
  started_with: unknown;
  check_threads: boolean | null;
  thread_reviewer: unknown;
  project_id: string | null;
  root_path: string | null;
  run_provider: string | null;
  used_model: string | null;
  run_model: string | null;
  snapshot_end_ref: string | null;
  base_commit: string | null;
  first_ref: string | null;
  changed: boolean;
}

async function changedIn(db: Queryable, workspaceId: string, runId: string): Promise<boolean> {
  const changes = await runChanges(db, workspaceId, runId).catch(() => null);
  return changes !== null && changes.revertedAt === null && changes.files.length > 0;
}

export async function checkContext(
  db: Queryable,
  threadId: string,
  runId: string | null,
): Promise<CheckContext | null> {
  const { rows } = await db.query<ContextRow>(
    `SELECT c.workspace_id, c.title, t.task, t.started_with, pf.check_threads, pf.thread_reviewer,
       place.id AS project_id, place.root_path, r.provider AS run_provider, r.used_model, r.model AS run_model, r.snapshot_end_ref,
       (SELECT cw.base_commit FROM chat_worktrees cw
        WHERE cw.conversation_id = c.id AND cw.removed_at IS NULL AND NOT cw.in_place
          AND cw.project_id = place.id
        ORDER BY cw.created_at LIMIT 1) AS base_commit,
       (SELECT first.snapshot_ref FROM runs first
        WHERE first.conversation_id = c.id AND first.snapshot_kind = 'git'
          AND first.snapshot_ref IS NOT NULL
        ORDER BY first.created_at, first.id LIMIT 1) AS first_ref,
       EXISTS (
         SELECT 1 FROM task_outcomes kept JOIN runs kr ON kr.id = kept.run_id
         WHERE kr.conversation_id = c.id AND kept.kept->'files'->0 IS NOT NULL
       ) AS changed
     FROM conversations c
     JOIN threads t ON t.conversation_id = c.id
     LEFT JOIN profiles pf ON pf.workspace_id = c.workspace_id
     LEFT JOIN LATERAL (
       SELECT p.id, p.root_path FROM conversation_projects cp
       JOIN projects p ON p.id = cp.project_id
       WHERE cp.conversation_id = c.id ORDER BY cp.position, cp.created_at LIMIT 1
     ) place ON true
     LEFT JOIN runs r ON r.id = $2
     WHERE c.id = $1`,
    [threadId, runId],
  );
  const row = rows[0];
  if (!row) return null;
  const started = threadStartedWithSchema.safeParse(row.started_with).data;
  const changedCode =
    row.changed || (runId !== null && (await changedIn(db, row.workspace_id, runId)));
  return {
    workspaceId: row.workspace_id,
    title: row.title,
    task: row.task,
    enabled: row.check_threads ?? true,
    chosen: threadReviewerSchema.safeParse(row.thread_reviewer).data ?? null,
    provider: row.run_provider ?? started?.provider ?? '',
    model: row.used_model ?? row.run_model ?? started?.model ?? null,
    projectId: row.project_id,
    root: row.root_path,
    snapshot: row.snapshot_end_ref,
    base: row.base_commit ?? row.first_ref,
    changedCode,
  };
}
