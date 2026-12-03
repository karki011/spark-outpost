import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { cloneEnvironment, startGitClone } from '../projects/clone/clone-git.ts';
import { cloneFailure } from '../projects/clone/clone-failure.ts';
import { createProject } from '../projects/projects.ts';
import type { Queryable } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { READ_ONLY_FOLDER_MODE, agentUser, shareWithAgent } from './agent-user.ts';
import { HOSTED_GIT_SECRET } from './claude-account.ts';
import type { HostedRepository } from './run-settings.ts';

const run = promisify(execFile);

export class HostedCloneError extends Error {}

export type CloneRepository = (
  repository: HostedRepository,
  destination: string,
  token: string | null,
) => Promise<void>;

export interface RepoProjectDeps {
  db: Queryable;
  workspaceId: string;
  secrets: Pick<SecretStore, 'get'>;
  cloneRoot: string;
  cloneRepository?: CloneRepository | undefined;
}

const cloning = new Map<string, Promise<string>>();

export function tokenEnvironment(repository: HostedRepository, token: string | null) {
  if (!token) return {};
  const host = new URL(repository.url).host;
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.https://${host}/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

export const gitClone: CloneRepository = async (repository, destination, token) => {
  const cloned = startGitClone({
    gitPath: 'git',
    url: repository.url,
    destination,
    env: {
      ...cloneEnvironment(process.env, { allowFileProtocol: false }),
      ...tokenEnvironment(repository, token),
    },
    config: [],
    onLine: () => undefined,
  });
  const { code, output } = await cloned.done;
  if (code !== 0) {
    const failure = cloneFailure(output, token ? [token] : []);
    throw new HostedCloneError(`Could not clone ${repository.name}: ${failure.summary}`);
  }
};

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function lockFolders(cloneRoot: string, destination: string): Promise<void> {
  const parts = relative(cloneRoot, dirname(destination)).split(sep).filter(Boolean);
  let folder = cloneRoot;
  await shareWithAgent(folder, READ_ONLY_FOLDER_MODE);
  for (const part of parts) {
    folder = join(folder, part);
    await shareWithAgent(folder, READ_ONLY_FOLDER_MODE);
  }
}

async function cloneOnce(deps: RepoProjectDeps, repository: HostedRepository): Promise<string> {
  const destination = join(deps.cloneRoot, ...repository.id.split('/'));
  if (await exists(join(destination, '.git'))) return destination;
  await mkdir(dirname(destination), { recursive: true });
  await lockFolders(deps.cloneRoot, destination);
  const landing = `${destination}.cloning-${randomUUID()}`;
  const token = await deps.secrets.get(HOSTED_GIT_SECRET).catch(() => null);
  try {
    await (deps.cloneRepository ?? gitClone)(repository, landing, token);
    if (agentUser()) await run('chmod', ['-R', 'g-w', landing]);
    await rename(landing, destination);
  } catch (error) {
    await rm(landing, { recursive: true, force: true });
    throw error;
  }
  return destination;
}

export async function repositoryProject(
  deps: RepoProjectDeps,
  repository: HostedRepository,
): Promise<string> {
  const pending =
    cloning.get(repository.id) ??
    cloneOnce(deps, repository).finally(() => cloning.delete(repository.id));
  cloning.set(repository.id, pending);
  const root = await pending;
  const { project } = await createProject(deps.db, deps.workspaceId, root);
  return project.id;
}
