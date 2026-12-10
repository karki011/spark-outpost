import type { Project } from '@spark-outpost/contracts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { repoSlug } from '../ship/remote.ts';
import { FolderError } from './folders.ts';
import { moveChatWorktrees } from './move-chat-worktrees.ts';
import {
  PROJECT_COLUMNS,
  ProjectNotFoundError,
  getProject,
  projectRoot,
  projectRowAt,
  realHome,
  toProject,
  type ProjectRow,
} from './projects.ts';
import { folderRepo } from './folder-remote.ts';
import { linkedRepos, sameRemote } from './repo-identity.ts';

const UNIQUE_VIOLATION = '23505';
const TAKEN = 'That folder is already linked as another project';

export interface LocateDeps {
  db: Db;
  workspaceId: string;
}

export async function locateProject(
  deps: LocateDeps,
  projectId: string,
  rootPath: string,
): Promise<Project> {
  const project = await getProject(deps.db, deps.workspaceId, projectId);
  const root = await projectRoot(rootPath);
  if (root === project.rootPath) return project;
  const linked = (await linkedRepos({ db: deps.db, workspaceId: deps.workspaceId })).find(
    (entry) => entry.projectId === projectId,
  );
  if (!linked) {
    throw new FolderError(
      `Spark doesn’t know which repository ${project.name} was, so it can’t check that folder. Link the folder as a new project.`,
    );
  }
  const found = await folderRepo(root);
  if (found.kind !== 'repo') {
    throw new FolderError(`That folder isn’t a clone of ${linked.slug}: it has no GitHub remote.`);
  }
  if (!sameRemote(linked, found.repo)) {
    throw new FolderError(
      `That folder is a clone of ${repoSlug(found.repo)}, not ${linked.slug}. Choose the folder where ${linked.slug} is now.`,
    );
  }
  const row = await withTransaction(deps.db, async (client) => {
    const locked = await client.query<ProjectRow>(
      `SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = $1 AND workspace_id = $2 FOR UPDATE`,
      [projectId, deps.workspaceId],
    );
    const current = locked.rows[0];
    if (!current) throw new ProjectNotFoundError();
    if (current.root_path === root) return current;
    const other = await projectRowAt(client, deps.workspaceId, root);
    if (other && other.id !== projectId) throw new FolderError(`${TAKEN}: ${other.name}.`);
    const { rows } = await client
      .query<ProjectRow>(
        `UPDATE projects SET root_path = $3 WHERE id = $1 AND workspace_id = $2
         RETURNING ${PROJECT_COLUMNS}`,
        [projectId, deps.workspaceId, root],
      )
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === UNIQUE_VIOLATION)
          throw new FolderError(`${TAKEN}.`);
        throw error;
      });
    if (!rows[0]) throw new ProjectNotFoundError();
    await moveChatWorktrees(client, projectId, current.root_path, root);
    return rows[0];
  });
  return toProject(row, await realHome());
}
