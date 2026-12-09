import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { chatWorktreesOf, type ChatWorktree } from '../persistence/chat-worktrees.ts';
import type { Queryable } from '../persistence/db.ts';
import type { PullAddress } from '../persistence/tracked-pulls.ts';
import { pickRemote, runGit } from '../ship/git.ts';
import { parseRemoteUrl, type RemoteRepo } from '../ship/remote.ts';
import { pushedBranches } from './pushed-branches.ts';

export type ChatBranchKind = 'owned' | 'checked_out' | 'pushed';

export interface ChatBranch {
  name: string;
  kind: ChatBranchKind;
}

export interface ChatRepo {
  repo: RemoteRepo;
  branches: ChatBranch[];
}

const SHARED_BRANCHES = new Set(['main', 'master', 'develop', 'trunk']);

async function isFolder(target: string): Promise<boolean> {
  return stat(target).then(
    (info) => info.isDirectory(),
    () => false,
  );
}

export async function remoteRepo(root: string, branch: string | null): Promise<RemoteRepo | null> {
  if (!(await isFolder(root))) return null;
  const remote = await pickRemote(root, branch).catch(() => null);
  return remote ? parseRemoteUrl(remote.url) : null;
}

export async function checkedOut(root: string): Promise<string | null> {
  const result = await runGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(
    () => null,
  );
  return result && result.code === 0 ? result.stdout.trim() || null : null;
}

async function worktreeBranches(worktree: ChatWorktree): Promise<ChatBranch[]> {
  const shared = (name: string) => SHARED_BRANCHES.has(name) || name === worktree.baseBranch;
  const branches: ChatBranch[] = [];
  if (!shared(worktree.branch)) {
    branches.push({ name: worktree.branch, kind: worktree.ownsBranch ? 'owned' : 'checked_out' });
  }
  const current = await checkedOut(worktree.path);
  if (current && current !== worktree.branch && !shared(current)) {
    branches.push({ name: current, kind: 'checked_out' });
  }
  return branches;
}

export const sameRepo = (a: RemoteRepo, b: RemoteRepo) =>
  a.host.toLowerCase() === b.host.toLowerCase() &&
  a.owner.toLowerCase() === b.owner.toLowerCase() &&
  a.name.toLowerCase() === b.name.toLowerCase();

function add(repos: ChatRepo[], repo: RemoteRepo, branches: readonly ChatBranch[]) {
  const known = repos.find((entry) => sameRepo(entry.repo, repo));
  if (!known) {
    repos.push({ repo, branches: [...branches] });
    return;
  }
  for (const branch of branches) {
    if (!known.branches.some((entry) => entry.name === branch.name)) known.branches.push(branch);
  }
}

async function linkedRoots(db: Queryable, conversationId: string): Promise<string[]> {
  const { rows } = await db.query<{ root_path: string }>(
    `SELECT p.root_path FROM conversation_projects cp JOIN projects p ON p.id = cp.project_id
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at`,
    [conversationId],
  );
  return rows.map((row) => row.root_path);
}

export interface ChatReposAndPushes {
  repos: ChatRepo[];
  pushedElsewhere: ChatRepo[];
}

export async function chatReposAndPushes(
  db: Queryable,
  conversationId: string,
): Promise<ChatReposAndPushes> {
  const repos: ChatRepo[] = [];
  for (const worktree of await chatWorktreesOf(db, conversationId)) {
    const repo = await remoteRepo(worktree.path, worktree.branch);
    if (repo) add(repos, repo, await worktreeBranches(worktree));
  }
  for (const root of await linkedRoots(db, conversationId)) {
    const repo = await remoteRepo(root, null);
    if (repo) add(repos, repo, []);
  }
  const pushedElsewhere = await addPushed(db, conversationId, repos);
  return { repos, pushedElsewhere };
}

export async function chatRepos(db: Queryable, conversationId: string): Promise<ChatRepo[]> {
  return (await chatReposAndPushes(db, conversationId)).repos;
}

export function pushFolder(cwd: string | null): string | null {
  if (!cwd) return null;
  if (cwd === '~' || cwd.startsWith('~/')) return path.join(homedir(), cwd.slice(1));
  return path.isAbsolute(cwd) ? cwd : null;
}

async function addPushed(
  db: Queryable,
  conversationId: string,
  repos: ChatRepo[],
): Promise<ChatRepo[]> {
  const elsewhere: ChatRepo[] = [];
  const pushed = await pushedBranches(db, conversationId);
  const linked = repos.map((entry) => entry.repo);
  const byCwd = new Map<string, RemoteRepo | null>();
  for (const branch of pushed) {
    if (SHARED_BRANCHES.has(branch.name)) continue;
    const pushedBranch: ChatBranch = { name: branch.name, kind: 'pushed' };
    const folder = pushFolder(branch.cwd);
    let resolved: RemoteRepo | null = null;
    if (folder) {
      if (!byCwd.has(folder)) byCwd.set(folder, await remoteRepo(folder, null));
      resolved = byCwd.get(folder) ?? null;
    }
    const repo = resolved ?? (linked.length === 1 ? linked[0]! : null);
    const known = repo ? linked.find((entry) => sameRepo(entry, repo)) : undefined;
    if (known) add(repos, known, [pushedBranch]);
    else if (resolved) add(elsewhere, resolved, [pushedBranch]);
  }
  return elsewhere;
}

const repoOf = (address: PullAddress): RemoteRepo => ({
  host: address.host,
  owner: address.owner,
  name: address.repo,
});

export function chatRepoOf(repos: readonly ChatRepo[], address: PullAddress): ChatRepo | null {
  return repos.find((entry) => sameRepo(entry.repo, repoOf(address))) ?? null;
}

export function ownedBranch(
  repos: readonly ChatRepo[],
  address: PullAddress,
  head: string | null,
): string | null {
  const owned = (chatRepoOf(repos, address)?.branches ?? []).filter(
    (branch) => branch.kind === 'owned',
  );
  if (head === null) return owned[0]?.name ?? null;
  return owned.some((branch) => branch.name === head) ? head : null;
}

export function pushedHere(
  repos: readonly ChatRepo[],
  address: PullAddress,
  head: string,
): boolean {
  return (chatRepoOf(repos, address)?.branches ?? []).some(
    (branch) => branch.name === head && branch.kind === 'pushed',
  );
}

export function checkedOutHere(
  repos: readonly ChatRepo[],
  address: PullAddress,
  head: string,
): boolean {
  return (chatRepoOf(repos, address)?.branches ?? []).some(
    (branch) => branch.name === head && branch.kind !== 'pushed',
  );
}
