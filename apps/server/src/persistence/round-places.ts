import type { ChatWorktree } from './chat-worktrees.ts';
import type { Queryable } from './db.ts';

export interface RoundPlace {
  path: string;
  root: string;
  main: string | null;
}

interface PlaceRow {
  work_path: string | null;
  work_root: string | null;
  work_main: string | null;
}

function toPlace(row: PlaceRow | undefined): RoundPlace | null {
  if (!row?.work_path || !row.work_root) return null;
  return { path: row.work_path, root: row.work_root, main: row.work_main };
}

export async function saveRoundPlace(
  db: Queryable,
  watchId: string,
  place: RoundPlace | null,
): Promise<void> {
  await db.query(
    'UPDATE pr_watches SET work_path = $2, work_root = $3, work_main = $4 WHERE id = $1',
    [watchId, place?.path ?? null, place?.root ?? null, place?.main ?? null],
  );
}

export async function roundPlaceOf(db: Queryable, watchId: string): Promise<RoundPlace | null> {
  const { rows } = await db.query<PlaceRow>(
    'SELECT work_path, work_root, work_main FROM pr_watches WHERE id = $1',
    [watchId],
  );
  return toPlace(rows[0]);
}

export function standsApart(place: Pick<RoundPlace, 'path' | 'root'>): boolean {
  return place.path !== place.root;
}

interface CheckoutRow {
  id: string;
  conversation_id: string;
  branch: string;
  base: string | null;
  head_sha: string | null;
  work_path: string;
  project_id: string | null;
  repo_root: string | null;
}

export async function roundCheckoutAt(db: Queryable, path: string): Promise<ChatWorktree | null> {
  const { rows } = await db.query<CheckoutRow>(
    `SELECT w.id, w.conversation_id, w.branch, w.base, w.head_sha, w.work_path,
       COALESCE(cw.project_id, p.id) AS project_id,
       COALESCE(cw.repo_root, p.root_path) AS repo_root
     FROM pr_watches w
     LEFT JOIN chat_worktrees cw
       ON cw.conversation_id = w.conversation_id AND cw.path = w.work_root
      AND cw.removed_at IS NULL
     LEFT JOIN conversation_projects cp ON cp.conversation_id = w.conversation_id
     LEFT JOIN projects p ON p.id = cp.project_id AND p.root_path = w.work_root
     WHERE w.work_path = $1 AND w.work_path <> w.work_root AND w.pr_state = 'open'
       AND w.follow_up AND w.task_id IS NOT NULL AND w.branch <> ''
       AND COALESCE(cw.project_id, p.id) IS NOT NULL
     ORDER BY w.updated_at DESC LIMIT 1`,
    [path],
  );
  const row = rows[0];
  if (!row?.project_id || !row.repo_root) return null;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    projectId: row.project_id,
    repoRoot: row.repo_root,
    path: row.work_path,
    branch: row.branch,
    baseBranch: row.base,
    baseCommit: row.head_sha ?? '',
    landedCommit: null,
    inPlace: false,
    ownsBranch: true,
    adopted: null,
  };
}

export interface KeptPlace {
  id: string;
  open: boolean;
  place: RoundPlace;
}

export async function sparkMadePlaces(db: Queryable): Promise<KeptPlace[]> {
  const { rows } = await db.query<PlaceRow & { id: string; open: boolean }>(
    `SELECT id, pr_state = 'open' AS open, work_path, work_root, work_main FROM pr_watches
     WHERE work_main IS NOT NULL`,
  );
  return rows.flatMap((row) => {
    const place = toPlace(row);
    return place ? [{ id: row.id, open: row.open, place }] : [];
  });
}
