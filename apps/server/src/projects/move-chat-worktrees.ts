import { access } from 'node:fs/promises';
import path from 'node:path';
import type { DbClient, Queryable } from '../persistence/db.ts';
import { FolderError } from './folders.ts';
import { git } from './snapshot.ts';
import { worktreePath } from './worktrees.ts';

export interface StoredWorktree {
  id: string;
  repoRoot: string;
  path: string;
  inPlace: boolean;
}

export interface WorktreeMove {
  id: string;
  repoRoot: string;
  path: string;
  folder: string | null;
}

const inside = (relative: string) =>
  relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));

export function plannedMoves(
  stored: readonly StoredWorktree[],
  oldRoot: string,
  newRoot: string,
): WorktreeMove[] {
  return stored.flatMap((worktree) => {
    if (worktree.repoRoot !== oldRoot) return [];
    const under = path.relative(oldRoot, worktree.path);
    if (!inside(under)) return [];
    const oldFolder = worktreePath(oldRoot, worktree.id);
    const linked = !worktree.inPlace && inside(path.relative(oldFolder, worktree.path));
    return [
      {
        id: worktree.id,
        repoRoot: newRoot,
        path: path.join(newRoot, under),
        folder: linked ? worktreePath(newRoot, worktree.id) : null,
      },
    ];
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

function repairFailed(error: unknown): FolderError {
  const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
  return new FolderError(
    `Spark couldn’t reconnect the chats’ worktrees in that folder (${reason}); nothing in Spark changed. Try Locate again.`,
  );
}

async function reconnect(newRoot: string, move: WorktreeMove): Promise<void> {
  if (!move.folder || !(await exists(move.folder))) return;
  await git(newRoot, ['worktree', 'repair', move.folder]);
  await git(move.path, ['status', '--porcelain']);
}

export async function moveChatWorktrees(
  client: DbClient,
  projectId: string,
  oldRoot: string,
  newRoot: string,
): Promise<void> {
  const moves = plannedMoves(await storedWorktrees(client, projectId), oldRoot, newRoot);
  for (const move of moves) {
    await client.query('UPDATE chat_worktrees SET repo_root = $2, path = $3 WHERE id = $1', [
      move.id,
      move.repoRoot,
      move.path,
    ]);
  }
  try {
    for (const move of moves) await reconnect(newRoot, move);
  } catch (error) {
    throw repairFailed(error);
  }
}
