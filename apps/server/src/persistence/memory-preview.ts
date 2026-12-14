import {
  memoryPreviewCoverageSchema,
  type MemoryHistoryRange,
  type MemoryPreviewCoverage,
  type MemoryPreviewStatus,
} from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';
import { abandonedRun } from './hidden-runs.ts';
import { newId } from './ids.ts';
import type { PreviewScope } from './memory-preview-chats.ts';

export async function memoryHistoryEnabled(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query<{ enabled: boolean }>(
    'SELECT memory_history AS enabled FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.enabled ?? false;
}

export async function setMemoryHistoryEnabled(
  db: Queryable,
  workspaceId: string,
  enabled: boolean,
): Promise<void> {
  await db.query(
    `INSERT INTO profiles (workspace_id, memory_history) VALUES ($1, $2)
     ON CONFLICT (workspace_id) DO UPDATE SET memory_history = EXCLUDED.memory_history`,
    [workspaceId, enabled],
  );
}

export interface StoredPreview extends PreviewScope {
  id: string;
  range: MemoryHistoryRange;
  status: MemoryPreviewStatus;
  result: MemoryPreviewCoverage | null;
  createdAt: Date;
  finishedAt: Date | null;
}

interface PreviewRow {
  id: string;
  workspace_id: string;
  history_range: MemoryHistoryRange;
  include_archived: boolean;
  since: Date | null;
  status: MemoryPreviewStatus;
  result: unknown;
  created_at: Date;
  finished_at: Date | null;
}

function storedResult(value: unknown): MemoryPreviewCoverage | null {
  const parsed = memoryPreviewCoverageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function storedPreview(
  db: Queryable,
  workspaceId: string,
): Promise<StoredPreview | null> {
  const { rows } = await db.query<PreviewRow>(
    `SELECT id, workspace_id, history_range, include_archived, since, status, result, created_at,
       finished_at
     FROM memory_previews WHERE workspace_id = $1`,
    [workspaceId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    range: row.history_range,
    includeArchived: row.include_archived,
    since: row.since,
    status: row.status,
    result: storedResult(row.result),
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export async function replacePreview(
  db: Queryable,
  scope: PreviewScope,
  range: MemoryHistoryRange,
): Promise<string> {
  const id = newId();
  await db.query('DELETE FROM memory_previews WHERE workspace_id = $1', [scope.workspaceId]);
  await db.query(
    `INSERT INTO memory_previews (workspace_id, id, history_range, include_archived, since, status)
     VALUES ($1, $2, $3, $4, $5, 'running')`,
    [scope.workspaceId, id, range, scope.includeArchived, scope.since],
  );
  return id;
}

export async function movePreview(
  db: Queryable,
  workspaceId: string,
  from: 'running' | 'stopped',
  to: 'running' | 'stopped',
): Promise<boolean> {
  const { rowCount } = await db.query(
    'UPDATE memory_previews SET status = $3 WHERE workspace_id = $1 AND status = $2',
    [workspaceId, from, to],
  );
  return rowCount === 1;
}

export async function finishPreview(
  db: Queryable,
  previewId: string,
  result: MemoryPreviewCoverage,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE memory_previews SET status = 'finished', finished_at = now(), result = $2
     WHERE id = $1 AND status = 'running'`,
    [previewId, JSON.stringify(result)],
  );
  return rowCount === 1;
}

export async function deletePreview(db: Queryable, workspaceId: string): Promise<void> {
  await db.query('DELETE FROM memory_previews WHERE workspace_id = $1', [workspaceId]);
}

export interface PreviewRunState {
  running: boolean;
  error: string | null;
  costUsd: number | null;
}

export async function previewRunState(
  db: Queryable,
  previewId: string,
  now = new Date(),
): Promise<PreviewRunState> {
  const { rows } = await db.query<{
    status: string | null;
    error: string | null;
    created_at: Date | null;
    run_status: string | null;
    run_finished_at: Date | null;
    cost: number | null;
  }>(
    `SELECT l.status, l.error, l.created_at, l.run_status, l.run_finished_at,
       (SELECT sum(r.cost_usd)::float8 FROM chat_suggestion_runs x JOIN runs r ON r.id = x.run_id
        WHERE x.input ->> 'previewId' = $1) AS cost
     FROM (SELECT 1) one LEFT JOIN LATERAL (
       SELECT x.status, x.error, x.created_at, r.status AS run_status,
         r.finished_at AS run_finished_at
       FROM chat_suggestion_runs x LEFT JOIN runs r ON r.id = x.run_id
       WHERE x.input ->> 'previewId' = $1 ORDER BY x.created_at DESC LIMIT 1
     ) l ON true`,
    [previewId],
  );
  const row = rows[0];
  const running =
    row?.status === 'running' &&
    row.created_at !== null &&
    !abandonedRun(
      { runStatus: row.run_status, runFinishedAt: row.run_finished_at, createdAt: row.created_at },
      now,
    );
  return {
    running,
    error: row?.status === 'failed' ? row.error : null,
    costUsd: row?.cost ?? null,
  };
}
