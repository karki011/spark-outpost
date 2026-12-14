import { isRemote, remoteDeviceOf } from '../remote/principal.ts';
import { recordRemoteAudit } from '../remote/store.ts';
import { isGitInternalPath } from '../remote/redaction.ts';
import { mkdir, realpath } from 'node:fs/promises';
import { Router, type Request } from 'express';
import {
  ATTACHMENT_TEXT_MAX_BYTES,
  attachProjectFileRequestSchema,
  conversationOrderRequestSchema,
  createFolderRequestSchema,
  createProjectRequestSchema,
  instructionsPathSchema,
  projectOrderRequestSchema,
  removedProjectSchema,
  setCampLeaderRequestSchema,
  updateProjectRequestSchema,
  updateReposFoldersRequestSchema,
  type ProjectFileContent,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { saveAttachment } from '../persistence/attachments.ts';
import { openCampConversation } from '../persistence/camp-conversations.ts';
import { setCampLeader } from '../persistence/camp-leader.ts';
import { isUtf8Text } from '../persistence/attachment-content.ts';
import { createFolder, listFolders } from '../projects/folders.ts';
import { readInstructionsFile } from '../projects/instructions-file.ts';
import { currentBranch, initRepository, repositoryState } from '../projects/git.ts';
import { listProjectFiles } from '../projects/project-files.ts';
import { projectPolicy, readProjectFile } from '../projects/project-fs.ts';
import { PathRefusedError, type PathPolicy, type RefusalReason } from '../projects/path-policy.ts';
import { removeProject, restoreProject } from '../projects/project-removal.ts';
import { locateProject } from '../projects/locate-project.ts';
import { refreshProjectRepo } from '../projects/repo-identity.ts';
import {
  effectiveReposFolders,
  saveReposFolders,
  sparkReposRules,
} from '../projects/repos-folders.ts';
import {
  createProject,
  getProject,
  realHome,
  listProjects,
  orderProjectChats,
  orderProjects,
  updateProject,
} from '../projects/projects.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { BadRequestError, paramId, parseBody } from './validation.ts';
import { forgettingProjectSignIns } from '../browser/sign-ins.ts';

export interface ProjectRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  cloneTest?: { root: string } | null;
}

const TOO_LARGE = `That file is too large. Text files must be ${ATTACHMENT_TEXT_MAX_BYTES / 1024} KB or smaller.`;

const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
  'not absolute': 'That file is outside the camp folder.',
  'outside the project': 'That file is outside the camp folder.',
  'secret file': "Spark Outpost won't attach secret files like .env.",
  'inside .git': "Spark Outpost won't change files inside .git.",
  'not a file': 'That path is not a file.',
  'larger than 1 MB': TOO_LARGE,
};

function queryText(req: Request, name: string): string {
  const value = req.query[name];
  return typeof value === 'string' ? value : '';
}

async function openProject(db: Db, workspaceId: string, id: string): Promise<PathPolicy> {
  const project = await getProject(db, workspaceId, id);
  try {
    return await projectPolicy([project.rootPath]);
  } catch {
    throw new BadRequestError(`The folder ${project.rootPath} is missing. Link the camp again.`);
  }
}

async function readForAttachment(policy: PathPolicy, requested: string) {
  try {
    return await readProjectFile(policy, requested);
  } catch (error) {
    if (error instanceof PathRefusedError) {
      throw new BadRequestError(REFUSAL_MESSAGES[error.reason]);
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new BadRequestError("That file doesn't exist in the camp.");
    }
    throw error;
  }
}

const ONLY_ON_MAC = 'This file is only shown on your Mac.';

export function projectRoutes({
  db,
  workspaceId,
  secrets,
  cloneTest = null,
}: ProjectRouteDeps): Router {
  const folderHome = async () => {
    if (!cloneTest) return realHome();
    await mkdir(cloneTest.root, { recursive: true });
    return realpath(cloneTest.root);
  };
  const router = Router();

  router.get('/folders', async (req, res) => {
    res.json(
      await listFolders(queryText(req, 'path') || undefined, {
        home: await folderHome(),
        instructionFiles: queryText(req, 'files') === 'instructions',
        programs: queryText(req, 'files') === 'executable',
        hidden: queryText(req, 'hidden') === '1',
      }),
    );
  });

  router.post('/folders', async (req, res) => {
    const { parent, name } = parseBody(createFolderRequestSchema, req);
    const created = await createFolder(parent, name, await folderHome());
    const device = remoteDeviceOf(res);
    if (device) {
      await recordRemoteAudit(db, workspaceId, {
        action: 'folder_created',
        device,
        method: req.method,
        path: req.path,
        status: 201,
        detail: { folder: created },
      });
    }
    res.status(201).json({ path: created });
  });

  router.get('/instructions-file', async (req, res) => {
    const requested = instructionsPathSchema.safeParse(queryText(req, 'path'));
    if (!requested.success) throw new BadRequestError('Choose a file by its full path.');
    res.json(await readInstructionsFile(requested.data));
  });

  router.get('/projects', async (_req, res) => {
    res.json(await listProjects(db, workspaceId));
  });

  router.post('/projects', async (req, res) => {
    const { rootPath } = parseBody(createProjectRequestSchema, req);
    const { project, created } = await createProject(db, workspaceId, rootPath);
    await refreshProjectRepo({ db, workspaceId }, project).catch((error: unknown) => {
      console.error('Could not read the new project’s repository', error);
    });
    res.status(created ? 201 : 200).json(project);
  });

  router.put('/projects/:id/root', async (req, res) => {
    const { rootPath } = parseBody(createProjectRequestSchema, req);
    res.json(await locateProject({ db, workspaceId }, paramId(req), rootPath));
  });

  router.get('/repos-folders', async (_req, res) => {
    res.json({ folders: await effectiveReposFolders(db, workspaceId, sparkReposRules()) });
  });

  router.put('/repos-folders', async (req, res) => {
    const { folders } = parseBody(updateReposFoldersRequestSchema, req);
    res.json({ folders: await saveReposFolders(db, workspaceId, folders, sparkReposRules()) });
  });

  router.put('/projects/order', async (req, res) => {
    const { projectIds } = parseBody(projectOrderRequestSchema, req);
    await orderProjects(db, workspaceId, projectIds);
    res.status(204).end();
  });

  router.put('/projects/:id/chat-order', async (req, res) => {
    const { conversationIds } = parseBody(conversationOrderRequestSchema, req);
    await orderProjectChats(db, workspaceId, paramId(req), conversationIds);
    res.status(204).end();
  });

  router.post('/projects/restore', async (req, res) => {
    const removed = parseBody(removedProjectSchema, req);
    const project = isRemote(res)
      ? { ...removed.project, campLeaderTeammateId: null }
      : removed.project;
    res.status(201).json(await restoreProject(db, workspaceId, { ...removed, project }));
  });

  router.patch('/projects/:id', async (req, res) => {
    const change = parseBody(updateProjectRequestSchema, req);
    res.json(await updateProject(db, workspaceId, paramId(req), change));
  });

  router.post('/projects/:id/camp-conversation', async (req, res) => {
    const conversationId = await openCampConversation(db, workspaceId, paramId(req));
    res.json({ conversationId });
  });

  router.put('/projects/:id/camp-leader', async (req, res) => {
    const { teammateId } = parseBody(setCampLeaderRequestSchema, req);
    const id = paramId(req);
    await setCampLeader(db, workspaceId, id, teammateId);
    res.json(await getProject(db, workspaceId, id));
  });

  router.delete('/projects/:id', async (req, res) => {
    const id = paramId(req);
    res.json(
      await forgettingProjectSignIns({ db, secrets }, id, () => removeProject(db, workspaceId, id)),
    );
  });

  router.get('/projects/:id/git', async (req, res) => {
    const policy = await openProject(db, workspaceId, paramId(req));
    const root = policy.roots[0]!.path;
    res.json({ branch: await currentBranch(root), ...(await repositoryState(root)) });
  });

  router.post('/projects/:id/git-init', async (req, res) => {
    const policy = await openProject(db, workspaceId, paramId(req));
    const root = policy.roots[0]!.path;
    await initRepository(root);
    res.json({ branch: await currentBranch(root), repository: true, problem: null });
  });

  router.get('/projects/:id/files', async (req, res) => {
    const policy = await openProject(db, workspaceId, paramId(req));
    res.json(await listProjectFiles(policy.roots[0]!, queryText(req, 'query')));
  });

  router.get('/projects/:id/file', async (req, res) => {
    const requested = queryText(req, 'path');
    if (!requested) throw new BadRequestError('Name a file to open.');
    if (isRemote(res) && isGitInternalPath(requested)) {
      res.status(403).json({ error: ONLY_ON_MAC });
      return;
    }
    const policy = await openProject(db, workspaceId, paramId(req));
    const file = await readForAttachment(policy, requested);
    if (file.data.includes(0)) {
      throw new BadRequestError("That file isn't text, so it can't be shown here.");
    }
    const content: ProjectFileContent = {
      path: file.relative,
      text: file.data.toString('utf8'),
      bytes: file.data.length,
    };
    res.json(content);
  });

  router.post('/projects/:id/attachments', async (req, res) => {
    const { path } = parseBody(attachProjectFileRequestSchema, req);
    if (isRemote(res) && isGitInternalPath(path)) {
      res.status(403).json({ error: ONLY_ON_MAC });
      return;
    }
    const policy = await openProject(db, workspaceId, paramId(req));
    const file = await readForAttachment(policy, path);
    if (file.data.length > ATTACHMENT_TEXT_MAX_BYTES) throw new BadRequestError(TOO_LARGE);
    if (!isUtf8Text(file.data)) {
      throw new BadRequestError('Only text files can be attached from a camp folder.');
    }
    const attachment = await saveAttachment(db, workspaceId, {
      name: file.relative,
      mediaType: 'text/plain',
      data: file.data,
      sourcePath: file.relative,
    });
    res.status(201).json(attachment);
  });

  return router;
}
