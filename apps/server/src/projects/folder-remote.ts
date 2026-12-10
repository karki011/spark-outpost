import { access } from 'node:fs/promises';
import { runGit } from '../ship/git.ts';
import { parseRemoteUrl, type RemoteRepo } from '../ship/remote.ts';

export type FolderRepo =
  | { kind: 'missing' }
  | { kind: 'unknown' }
  | { kind: 'none' }
  | { kind: 'repo'; repo: RemoteRepo; remote: string };

type Git = (root: string, args: string[]) => Promise<{ code: number; stdout: string }>;

const CONFIG_KEY_UNSET = 1;
const GONE = new Set(['ENOENT', 'ENOTDIR']);

interface NamedUrl {
  name: string;
  url: string;
}

async function remoteUrl(git: Git, root: string, name: string): Promise<string | null | undefined> {
  const read = await git(root, ['config', '--get', `remote.${name}.url`]).catch(() => null);
  if (read?.code === 0) return read.stdout.trim() || null;
  if (read?.code === CONFIG_KEY_UNSET) return null;
  return undefined;
}

function preferred(found: NamedUrl[]): NamedUrl | null {
  return found.find((remote) => remote.name === 'origin') ?? found[0] ?? null;
}

export async function folderRepo(root: string, git: Git = runGit): Promise<FolderRepo> {
  const reached = await access(root).then(
    () => 'present' as const,
    (error: NodeJS.ErrnoException) => (GONE.has(error.code ?? '') ? 'missing' : 'unknown'),
  );
  if (reached !== 'present') return { kind: reached };
  const listed = await git(root, ['remote']).catch(() => null);
  if (listed?.code !== 0) return { kind: 'unknown' };
  const names = listed.stdout
    .split('\n')
    .map((name) => name.trim())
    .filter(Boolean);
  const found: NamedUrl[] = [];
  for (const name of names) {
    const url = await remoteUrl(git, root, name);
    if (url === undefined) return { kind: 'unknown' };
    if (url) found.push({ name, url });
  }
  const remote = preferred(found);
  const repo = remote ? parseRemoteUrl(remote.url) : null;
  return repo && remote ? { kind: 'repo', repo, remote: remote.name } : { kind: 'none' };
}
