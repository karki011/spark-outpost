import { randomUUID } from 'node:crypto';
import { chmod, mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { cloneEnvironment, startGitClone } from '../projects/clone/clone-git.ts';
import { cloneFailure } from '../projects/clone/clone-failure.ts';
import { createProject } from '../projects/projects.ts';
import type { Queryable } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { agentUser } from './agent-user.ts';
import { HOSTED_GIT_SECRET } from './claude-account.ts';
import { clonePlace } from './checkout/create.ts';
import { trustedGit } from './checkout/trusted-git.ts';
import type { HostedRepository } from './run-settings.ts';

const PRIVATE_FOLDER_MODE = 0o700;

export class HostedCloneError extends Error {}
export class HostedBranchError extends Error {}

export type CloneRepository = (
  repository: HostedRepository,
  destination: string,
  token: string | null,
  signal: AbortSignal,
) => Promise<void>;

export const CLONE_DEADLINE_MS = 10 * 60_000;
const STOP_WAIT_MS = 15_000;
const LOW_SPEED = { GIT_HTTP_LOW_SPEED_LIMIT: '1000', GIT_HTTP_LOW_SPEED_TIME: '60' };

export interface RepoProjectDeps {
  db: Queryable;
  workspaceId: string;
  secrets: Pick<SecretStore, 'get'>;
  cloneRoot: string;
  cloneRepository?: CloneRepository | undefined;
  cloneDeadlineMs?: number | undefined;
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

export const gitClone: CloneRepository = async (repository, destination, token, signal) => {
  const cloned = startGitClone({
    gitPath: 'git',
    url: repository.url,
    destination,
    env: {
      ...cloneEnvironment(process.env, { allowFileProtocol: false }),
      ...LOW_SPEED,
      ...tokenEnvironment(repository, token),
    },
    config: [],
    onLine: () => undefined,
  });
  signal.addEventListener('abort', () => cloned.stop(), { once: true });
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

const FETCH_DEADLINE_MS = 2 * 60_000;

async function refreshClone(
  repository: HostedRepository,
  destination: string,
  token: string | null,
): Promise<void> {
  await trustedGit(
    clonePlace(destination),
    ['fetch', '--quiet', '--prune', repository.url, '+refs/heads/*:refs/remotes/origin/*'],
    {
      env: { ...LOW_SPEED, ...tokenEnvironment(repository, token) },
      timeoutMs: FETCH_DEADLINE_MS,
    },
  ).catch(() => console.error(`Could not fetch ${repository.name} before a run`));
}

async function keepPrivate(cloneRoot: string): Promise<void> {
  if (agentUser()) await chmod(cloneRoot, PRIVATE_FOLDER_MODE);
}

async function settled(work: Promise<void>, withinMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, withinMs);
  });
  await Promise.race([work.catch(() => undefined), waited]);
  clearTimeout(timer);
}

async function cloneWithin(
  deps: RepoProjectDeps,
  repository: HostedRepository,
  landing: string,
  token: string | null,
): Promise<void> {
  const deadlineMs = deps.cloneDeadlineMs ?? CLONE_DEADLINE_MS;
  const deadline = new AbortController();
  const cloned = (deps.cloneRepository ?? gitClone)(repository, landing, token, deadline.signal);
  cloned.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), deadlineMs);
  });
  try {
    const outcome = await Promise.race([cloned.then(() => 'cloned' as const), late]);
    if (outcome === 'cloned') return;
    deadline.abort();
    await settled(cloned, Math.min(STOP_WAIT_MS, deadlineMs));
    throw new HostedCloneError(`Cloning ${repository.name} took too long. Try again.`);
  } finally {
    clearTimeout(timer);
  }
}

async function cloneOnce(deps: RepoProjectDeps, repository: HostedRepository): Promise<string> {
  const destination = join(deps.cloneRoot, ...repository.id.split('/'));
  await mkdir(deps.cloneRoot, { recursive: true });
  await keepPrivate(deps.cloneRoot);
  const token = await deps.secrets.get(HOSTED_GIT_SECRET).catch(() => null);
  if (await exists(join(destination, '.git'))) {
    if (agentUser()) await refreshClone(repository, destination, token);
    return destination;
  }
  await mkdir(dirname(destination), { recursive: true });
  const landing = `${destination}.cloning-${randomUUID()}`;
  try {
    await cloneWithin(deps, repository, landing, token);
    await rename(landing, destination);
  } catch (error) {
    await rm(landing, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
      () => undefined,
    );
    throw error;
  }
  return destination;
}

export interface RepositoryProject {
  projectId: string;
  root: string;
}

async function hasBranch(root: string, branch: string): Promise<boolean> {
  for (const ref of [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]) {
    const found = await trustedGit(clonePlace(root), [
      'rev-parse',
      '--verify',
      '-q',
      `${ref}^{commit}`,
    ]).catch(() => '');
    if (found.trim()) return true;
  }
  return false;
}

export async function requireBranch(
  { root }: RepositoryProject,
  repository: HostedRepository,
  branch: string,
): Promise<void> {
  if (!(await hasBranch(root, branch))) {
    throw new HostedBranchError(`${repository.name} has no branch named ${branch}.`);
  }
}

export async function repositoryProject(
  deps: RepoProjectDeps,
  repository: HostedRepository,
): Promise<RepositoryProject> {
  const pending =
    cloning.get(repository.id) ??
    cloneOnce(deps, repository).finally(() => cloning.delete(repository.id));
  cloning.set(repository.id, pending);
  const root = await pending;
  const { project } = await createProject(deps.db, deps.workspaceId, root);
  return { projectId: project.id, root };
}
