import { access } from 'node:fs/promises';
import path from 'node:path';
import type { Queryable } from '../persistence/db.ts';
import { git } from './snapshot.ts';
import { repoTop } from './worktrees.ts';

export interface StoredWorktree {
  id: string;
  repoRoot: string;
  path: string;
  inPlace: boolean;
}

const inside = (relative: string) => !relative.startsWith('..') && !path.isAbsolute(relative);

export function movedWorktrees(
  stored: readonly StoredWorktree[],
  oldRoot: string,
  newRoot: string,
  newTop: string,
): StoredWorktree[] {
  return stored.flatMap((worktree) => {
    const project = path.relative(worktree.repoRoot, oldRoot);
    if (!inside(project) || path.relative(newTop, newRoot) !== project) return [];
    const under = path.relative(worktree.repoRoot, worktree.path);
    if (!inside(under)) return [];
    return [{ ...worktree, repoRoot: newTop, path: path.join(newTop, under) }];
  });
}

async function storedWorktrees(db: Queryable, projectId: string): Promise<StoredWorktree[]> {
  const { rows } = await db.query<{
    id: string;
    repo_root: string;
    path: string;
    in_place: boolean;
  }>(
    `SELECT id, repo_root, path, in_place FROM chat_worktrees
     WHERE project_id = $1 AND removed_at IS NULL`,
    [projectId],
  );
  return rows.map((row) => ({
    id: row.id,
    repoRoot: row.repo_root,
    path: row.path,
    inPlace: row.in_place,
  }));
}

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

export async function moveChatWorktrees(
  db: Queryable,
  projectId: string,
  oldRoot: string,
  newRoot: string,
): Promise<void> {
  const newTop = await repoTop(newRoot).catch(() => null);
  if (!newTop) return;
  const moved = movedWorktrees(await storedWorktrees(db, projectId), oldRoot, newRoot, newTop);
  for (const worktree of moved) {
    await db.query('UPDATE chat_worktrees SET repo_root = $2, path = $3 WHERE id = $1', [
      worktree.id,
      worktree.repoRoot,
      worktree.path,
    ]);
  }
  const linked: string[] = [];
  for (const worktree of moved) {
    if (!worktree.inPlace && (await exists(worktree.path))) linked.push(worktree.path);
  }
  if (linked.length === 0) return;
  await git(newTop, ['worktree', 'repair', ...linked]).catch((error: unknown) => {
    console.error('Could not repair the moved chat worktrees', error);
  });
}
