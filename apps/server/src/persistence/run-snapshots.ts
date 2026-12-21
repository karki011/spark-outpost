import type { Queryable } from './db.ts';

export type SnapshotKind = 'git' | 'files';

export interface RunSnapshot {
  kind: SnapshotKind;
  ref: string | null;
  root: string;
}

export interface RunSnapshotState {
  snapshot: RunSnapshot | null;
  status: string;
  revertedAt: Date | null;
  endRef: string | null;
}

export interface FileBackup {
  path: string;
  existed: boolean;
  content: Buffer | null;
}

export interface RootSnapshot extends RunSnapshot {
  position: number;
  projectId: string | null;
  endRef: string | null;
}

export async function saveSnapshot(
  db: Queryable,
  runId: string,
  snapshot: RunSnapshot,
): Promise<void> {
  await db.query(
    'UPDATE runs SET snapshot_kind = $2, snapshot_ref = $3, snapshot_root = $4 WHERE id = $1',
    [runId, snapshot.kind, snapshot.ref, snapshot.root],
  );
  await saveRootSnapshot(db, runId, 0, snapshot);
}

export async function saveRootSnapshot(
  db: Queryable,
  runId: string,
  position: number,
  snapshot: RunSnapshot,
): Promise<void> {
  await db.query(
    `INSERT INTO run_root_snapshots (run_id, position, root, project_id, kind, ref)
     SELECT r.id, $2, $3, (
       SELECT cp.project_id FROM conversation_projects cp
       JOIN projects p ON p.id = cp.project_id
       LEFT JOIN chat_worktrees cw ON cw.conversation_id = cp.conversation_id
        AND cw.project_id = cp.project_id AND cw.path = $3
       WHERE cp.conversation_id = r.conversation_id AND (p.root_path = $3 OR cw.path IS NOT NULL)
       ORDER BY cp.position, cp.created_at LIMIT 1
     ), $4, $5
     FROM runs r WHERE r.id = $1
     ON CONFLICT DO NOTHING`,
    [runId, position, snapshot.root, snapshot.kind, snapshot.ref],
  );
}

interface RootSnapshotRow {
  position: number;
  root: string;
  project_id: string | null;
  kind: SnapshotKind;
  ref: string | null;
  end_ref: string | null;
}

const ROOT_COLUMNS = 'position, root, project_id, kind, ref, end_ref';

function rootSnapshot(row: RootSnapshotRow): RootSnapshot {
  return {
    kind: row.kind,
    ref: row.ref,
    root: row.root,
    position: row.position,
    projectId: row.project_id,
    endRef: row.end_ref,
  };
}

function primaryOf(state: RunSnapshotState, rows: readonly RootSnapshotRow[]): RootSnapshot | null {
  if (!state.snapshot) return null;
  const row = rows.find((each) => each.position === 0 && each.root === state.snapshot?.root);
  return {
    ...state.snapshot,
    position: 0,
    projectId: row?.project_id ?? null,
    endRef: state.endRef,
  };
}

export async function savedRootSnapshot(
  db: Queryable,
  runId: string,
  root: string,
): Promise<RootSnapshot | null> {
  const { rows } = await db.query<RootSnapshotRow>(
    `SELECT ${ROOT_COLUMNS} FROM run_root_snapshots WHERE run_id = $1 AND root = $2`,
    [runId, root],
  );
  return rows[0] ? rootSnapshot(rows[0]) : null;
}

export async function listRootSnapshots(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<(RunSnapshotState & { roots: RootSnapshot[] }) | null> {
  const state = await getSnapshot(db, workspaceId, runId);
  if (!state) return null;
  const { rows } = await db.query<RootSnapshotRow>(
    `SELECT ${ROOT_COLUMNS} FROM run_root_snapshots WHERE run_id = $1 ORDER BY position`,
    [runId],
  );
  const primary = primaryOf(state, rows);
  const others = rows.filter((row) => row.position > 0).map(rootSnapshot);
  return { ...state, roots: primary ? [primary, ...others] : others };
}

export async function saveRootSnapshotEnd(
  db: Queryable,
  runId: string,
  position: number,
  ref: string,
): Promise<void> {
  await db.query('UPDATE run_root_snapshots SET end_ref = $3 WHERE run_id = $1 AND position = $2', [
    runId,
    position,
    ref,
  ]);
}

export async function savedSnapshot(
  db: Queryable,
  runId: string,
  root: string,
): Promise<RunSnapshot | null> {
  const { rows } = await db.query<{ snapshot_kind: SnapshotKind; snapshot_ref: string | null }>(
    `SELECT snapshot_kind, snapshot_ref FROM runs
     WHERE id = $1 AND snapshot_root = $2 AND snapshot_kind IS NOT NULL`,
    [runId, root],
  );
  const row = rows[0];
  return row ? { kind: row.snapshot_kind, ref: row.snapshot_ref, root } : null;
}

export async function getSnapshot(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<RunSnapshotState | null> {
  const { rows } = await db.query<{
    snapshot_kind: SnapshotKind | null;
    snapshot_ref: string | null;
    snapshot_root: string | null;
    status: string;
    reverted_at: Date | null;
    snapshot_end_ref: string | null;
  }>(
    `SELECT r.snapshot_kind, r.snapshot_ref, r.snapshot_root, r.status, r.reverted_at,
            r.snapshot_end_ref
     FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = $1 AND c.workspace_id = $2`,
    [runId, workspaceId],
  );
  const row = rows[0];
  if (!row) return null;
  const snapshot =
    row.snapshot_kind && row.snapshot_root
      ? { kind: row.snapshot_kind, ref: row.snapshot_ref, root: row.snapshot_root }
      : null;
  return {
    snapshot,
    status: row.status,
    revertedAt: row.reverted_at,
    endRef: row.snapshot_end_ref,
  };
}

export async function saveBackup(db: Queryable, runId: string, backup: FileBackup): Promise<void> {
  await db.query(
    `INSERT INTO run_file_backups (run_id, path, existed, content) VALUES ($1, $2, $3, $4)
     ON CONFLICT (run_id, path) DO NOTHING`,
    [runId, backup.path, backup.existed, backup.content],
  );
}

export async function listBackups(db: Queryable, runId: string): Promise<FileBackup[]> {
  const { rows } = await db.query<FileBackup>(
    'SELECT path, existed, content FROM run_file_backups WHERE run_id = $1 ORDER BY path',
    [runId],
  );
  return rows;
}

export async function markReverted(db: Queryable, runId: string): Promise<Date | null> {
  const { rows } = await db.query<{ reverted_at: Date }>(
    `UPDATE runs SET reverted_at = now() WHERE id = $1 AND reverted_at IS NULL
     RETURNING reverted_at`,
    [runId],
  );
  return rows[0]?.reverted_at ?? null;
}

export async function clearReverted(db: Queryable, runId: string): Promise<void> {
  await db.query('UPDATE runs SET reverted_at = NULL WHERE id = $1', [runId]);
}

export async function saveSnapshotEnd(db: Queryable, runId: string, ref: string): Promise<void> {
  await db.query('UPDATE runs SET snapshot_end_ref = $2 WHERE id = $1', [runId, ref]);
}

export interface BackupEnd {
  path: string;
  content: Buffer | null;
}

export async function saveBackupEnds(
  db: Queryable,
  runId: string,
  ends: readonly BackupEnd[],
): Promise<void> {
  for (const end of ends) {
    await db.query(
      `UPDATE run_file_backups SET end_recorded = true, end_content = $3
       WHERE run_id = $1 AND path = $2`,
      [runId, end.path, end.content],
    );
  }
}

export async function listBackupEnds(db: Queryable, runId: string): Promise<BackupEnd[]> {
  const { rows } = await db.query<{ path: string; end_content: Buffer | null }>(
    `SELECT path, end_content FROM run_file_backups WHERE run_id = $1 AND end_recorded
     ORDER BY path`,
    [runId],
  );
  return rows.map((row) => ({ path: row.path, content: row.end_content }));
}

interface LaterRun {
  runId: string;
  kind: SnapshotKind;
  ref: string | null;
}

export async function laterRunsOnRoot(
  db: Queryable,
  runId: string,
  root: string,
): Promise<LaterRun[]> {
  const { rows } = await db.query<{
    id: string;
    snapshot_kind: SnapshotKind;
    snapshot_ref: string | null;
  }>(
    `SELECT later.id, later.snapshot_kind, later.snapshot_ref
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN conversations lc ON lc.workspace_id = c.workspace_id
     JOIN runs later ON later.conversation_id = lc.id
     WHERE r.id = $1 AND later.snapshot_root = $2 AND later.snapshot_kind IS NOT NULL
       AND later.parent_run_id IS NULL
       AND (later.created_at, later.id) > (r.created_at, r.id)
     ORDER BY later.created_at, later.id`,
    [runId, root],
  );
  return rows.map((row) => ({ runId: row.id, kind: row.snapshot_kind, ref: row.snapshot_ref }));
}
