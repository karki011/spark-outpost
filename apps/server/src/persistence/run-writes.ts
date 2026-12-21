import type { Queryable } from './db.ts';

const ACTIVE = "('queued', 'running', 'awaiting_approval')";

export interface RunWrites {
  paths: string[];
  ranShell: boolean;
}

export async function overlappingRunsOnRoot(
  db: Queryable,
  runId: string,
  root: string,
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT other.id
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN conversations oc ON oc.workspace_id = c.workspace_id
     JOIN runs other ON other.conversation_id = oc.id
     WHERE r.id = $1 AND oc.id <> c.id AND other.parent_run_id IS NULL
       AND other.snapshot_root = $2 AND other.snapshot_kind IS NOT NULL
       AND other.started_at IS NOT NULL
       AND other.started_at < COALESCE(r.finished_at, now())
       AND (other.finished_at > COALESCE(r.started_at, r.created_at)
            OR (other.finished_at IS NULL AND other.status IN ${ACTIVE}))
     ORDER BY other.created_at, other.id`,
    [runId, root],
  );
  return rows.map((row) => row.id);
}

export async function runWrites(db: Queryable, runId: string): Promise<RunWrites> {
  const { rows } = await db.query<{ paths: string[] | null; ran_shell: boolean }>(
    `WITH RECURSIVE family AS (
       SELECT id FROM runs WHERE id = $1
       UNION SELECT child.id FROM runs child JOIN family f ON child.parent_run_id = f.id
     )
     SELECT
       ARRAY(
         SELECT b.path FROM run_file_backups b WHERE b.run_id IN (SELECT id FROM family)
         UNION
         SELECT jsonb_array_elements_text(a.payload->'fullPaths') FROM approvals a
         WHERE a.run_id IN (SELECT id FROM family) AND a.kind = 'edit' AND a.status = 'allowed'
           AND jsonb_typeof(a.payload->'fullPaths') = 'array'
         UNION
         SELECT e.payload->'content'->>'path' FROM run_events e
         WHERE e.run_id IN (SELECT id FROM family) AND e.type = 'ACTIVITY_SNAPSHOT'
           AND e.payload->>'activityType' = 'file_focus'
           AND e.payload->'content'->>'action' = 'edit'
           AND e.payload->'content'->>'path' IS NOT NULL
       ) AS paths,
       EXISTS (
         SELECT 1 FROM approvals a
         WHERE a.run_id IN (SELECT id FROM family) AND a.kind = 'execute' AND a.status = 'allowed'
       ) OR EXISTS (
         SELECT 1 FROM run_events e
         WHERE e.run_id IN (SELECT id FROM family) AND e.type = 'STEP_STARTED'
           AND e.payload->'metadata'->'spark'->>'toolKind' = 'execute'
       ) AS ran_shell`,
    [runId],
  );
  const row = rows[0];
  return { paths: row?.paths ?? [], ranShell: row?.ran_shell ?? false };
}
