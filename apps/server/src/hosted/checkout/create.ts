import { spawn } from 'node:child_process';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  rmdir,
  symlink,
  unlink,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { AgentCommandError, finished, runAsAgent, spawnAsAgent } from './agent-run.ts';
import {
  HostedCheckoutError,
  gitDirLinkOf,
  hostedCheckoutAt,
  treeOf,
  type CheckoutLayout,
} from './layout.ts';
import { trustedEnv, trustedGit, type GitPlace } from './trusted-git.ts';

export type CheckoutSource =
  | { kind: 'new'; branch: string; from: string }
  | { kind: 'existing'; branch: string }
  | { kind: 'remote'; branch: string; ref: string };

const PRIVATE = 0o700;
const AGENT_ENTERS = 0o2750;
const AGENT_CREATES = 0o2770;

export function clonePlace(clone: string): GitPlace {
  return { gitDir: join(clone, '.git'), workTree: clone };
}

export async function prepareLayout(layout: CheckoutLayout): Promise<void> {
  await mkdir(layout.trees, { recursive: true });
  await chmod(layout.trees, AGENT_ENTERS);
  for (const folder of [layout.gitDirs, layout.stages]) {
    await mkdir(folder, { recursive: true });
    await chmod(folder, PRIVATE);
  }
  await mkdir(layout.empty, { recursive: true });
  await chmod(layout.empty, 0o500);
}

function addArgs(tree: string, source: CheckoutSource): string[] {
  const base = ['worktree', 'add', '--quiet', '--no-checkout'];
  if (source.kind === 'new') return [...base, '-b', source.branch, tree, source.from];
  if (source.kind === 'existing') return [...base, tree, source.branch];
  return [...base, '--track', '-b', source.branch, tree, source.ref];
}

async function registeredGitDir(clone: string, tree: string): Promise<string> {
  const pointer = (await readFile(join(tree, '.git'), 'utf8')).trim();
  const named = pointer.replace(/^gitdir: /, '');
  if (!isAbsolute(named)) throw new HostedCheckoutError('git’s checkout pointer is malformed.');
  const gitDir = await realpath(named);
  const inside = relative(await realpath(join(clone, '.git', 'worktrees')), gitDir);
  if (inside === '' || inside.startsWith('..') || inside.includes(sep)) {
    throw new HostedCheckoutError('git put this checkout’s metadata somewhere unexpected.');
  }
  return gitDir;
}

async function register(clone: string, tree: string, source: CheckoutSource): Promise<string> {
  const place = clonePlace(clone);
  await trustedGit(place, ['worktree', 'prune']).catch(() => undefined);
  await trustedGit(place, addArgs(tree, source));
  const gitDir = await registeredGitDir(clone, tree);
  await trustedGit(place, ['worktree', 'lock', '--reason', 'Spark hosted run', tree]);
  await unlink(join(tree, '.git'));
  await rmdir(tree);
  return gitDir;
}

async function fillTree(
  id: string,
  gitDir: string,
  tree: string,
  layout: CheckoutLayout,
): Promise<void> {
  const stage = await mkdtemp(join(layout.stages, 'checkout-'));
  try {
    const files = join(stage, 'files');
    await mkdir(files, { mode: PRIVATE });
    const place = { gitDir, workTree: files };
    const env = { GIT_INDEX_FILE: join(stage, 'index') };
    await trustedGit(place, ['read-tree', 'HEAD'], { env });
    await trustedGit(place, ['checkout-index', '-a', '-f'], { env });
    const pack = spawn('tar', ['-c', '-f', '-', '-C', files, '.'], {
      env: trustedEnv(place, { COPYFILE_DISABLE: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const unpack = spawnAsAgent(id, 'tar', ['-x', '-f', '-', '--no-same-owner', '-C', tree]);
    unpack.stdout?.resume();
    pack.stdout!.pipe(unpack.stdin!);
    await Promise.all([finished(pack), finished(unpack)]);
    await runAsAgent(id, 'chmod', ['2770', tree]);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function createHostedCheckout(
  layout: CheckoutLayout,
  clone: string,
  tree: string,
  source: CheckoutSource,
): Promise<void> {
  const folder = dirname(tree);
  const id = relative(layout.trees, folder);
  const link = gitDirLinkOf(layout, id);
  await mkdir(folder, { mode: AGENT_CREATES });
  await chmod(folder, AGENT_CREATES);
  const gitDir = await register(clone, tree, source);
  await symlink(gitDir, link);
  try {
    await runAsAgent(id, 'mkdir', ['-m', '2770', '--', tree]);
    await chmod(folder, AGENT_ENTERS);
    if (!(await lstat(tree)).isDirectory())
      throw new AgentCommandError('The checkout is not a folder.');
    if (!hostedCheckoutAt(tree, layout))
      throw new HostedCheckoutError('The checkout is misplaced.');
    await fillTree(id, gitDir, tree, layout);
  } catch (error) {
    await removeHostedCheckout(layout, clone, tree).catch(() => undefined);
    throw error;
  }
}

export async function removeHostedCheckout(
  layout: CheckoutLayout,
  clone: string,
  tree: string,
): Promise<void> {
  const folder = dirname(tree);
  const id = relative(layout.trees, folder);
  if (treeOf(layout, id) !== tree) throw new HostedCheckoutError('That is not a hosted checkout.');
  const place = clonePlace(clone);
  await trustedGit(place, ['worktree', 'unlock', tree]).catch(() => undefined);
  await runAsAgent(id, 'find', [tree, '-mindepth', '1', '-delete']).catch(() => undefined);
  await rmdir(tree).catch(() => undefined);
  await rmdir(folder).catch(() => undefined);
  await trustedGit(place, ['worktree', 'prune']).catch(() => undefined);
  await unlink(gitDirLinkOf(layout, id)).catch(() => undefined);
}
