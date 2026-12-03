import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { git, gitChanges, isGitWorkTree, takeGitSnapshot } from '../../projects/snapshot.ts';
import { createHostedCheckout, prepareLayout, removeHostedCheckout } from './create.ts';
import {
  HostedCheckoutError,
  checkoutLayoutUnder,
  treeOf,
  useHostedCheckouts,
  type CheckoutLayout,
} from './layout.ts';

const run = promisify(execFile);
const SECRET = 'not-for-the-agent-4c1d';

async function sh(cwd: string, ...args: string[]) {
  return (
    await run('git', ['-C', cwd, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } })
  ).stdout;
}

async function exists(path: string) {
  return access(path).then(
    () => true,
    () => false,
  );
}

let base: string;
let clone: string;
let layout: CheckoutLayout;
let tree: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'spark-hosted-checkout-'));
  clone = join(base, 'repos', 'app');
  await mkdir(clone, { recursive: true });
  await sh(clone, 'init', '-q', '-b', 'main');
  await writeFile(join(clone, 'README.md'), 'hello\n');
  await mkdir(join(clone, 'src'));
  await writeFile(join(clone, 'src', 'app.ts'), 'export {};\n');
  await sh(clone, 'add', '.');
  await sh(clone, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  await writeFile(join(base, 'server-secret'), SECRET);
  layout = checkoutLayoutUnder(join(base, 'work'));
  await prepareLayout(layout);
  useHostedCheckouts(layout);
  tree = treeOf(layout, 'chat1');
  await createHostedCheckout(layout, clone, tree, {
    kind: 'new',
    branch: 'spark/t/x',
    from: 'main',
  });
});

afterEach(async () => {
  useHostedCheckouts(null);
  await rm(base, { recursive: true, force: true });
});

async function plantHostileTree() {
  await mkdir(join(tree, '.git', 'hooks'), { recursive: true });
  await writeFile(
    join(tree, '.git', 'config'),
    `[core]\n\tfsmonitor = touch ${base}/pwned-fsmonitor\n`,
  );
  await writeFile(
    join(tree, '.git', 'hooks', 'pre-commit'),
    `#!/bin/sh\ntouch ${base}/pwned-hook\n`,
  );
  await writeFile(join(tree, '.gitattributes'), '* filter=evil diff=evil\n');
  await writeFile(join(tree, '.gitmodules'), '[submodule "x"]\n\tpath = x\n\turl = file:///etc\n');
  await symlink(join(base, 'server-secret'), join(tree, 'secret-link'));
  await symlink(base, join(tree, 'outside-dir'));
  await writeFile(join(tree, '--upload-pack=touch pwned'), 'option-like name\n');
  await writeFile(join(tree, 'line\nbreak.txt'), 'newline\n');
  await mkdir(join(tree, 'nested'));
  await sh(join(tree, 'nested'), 'init', '-q');
  await writeFile(join(tree, 'nested', 'inner.txt'), 'inner\n');
}

describe('hosted checkout', () => {
  it('gives the agent a tree with no git folder and keeps git outside it', async () => {
    expect((await readdir(tree)).sort()).toEqual(['README.md', 'src']);
    await expect(sh(tree, 'status')).rejects.toThrow();
    expect(await isGitWorkTree(tree)).toBe(true);
    expect((await git(tree, ['symbolic-ref', 'HEAD'])).trim()).toBe('refs/heads/spark/t/x');
    expect(await sh(clone, 'worktree', 'list')).toContain('[spark/t/x] locked');
  });

  it('runs no git command that would read or write the agent’s files', async () => {
    await expect(git(tree, ['status'])).rejects.toBeInstanceOf(HostedCheckoutError);
    await expect(git(tree, ['add', '-A'])).rejects.toBeInstanceOf(HostedCheckoutError);
    await expect(git(tree, ['rev-parse', '--show-toplevel'])).rejects.toBeInstanceOf(
      HostedCheckoutError,
    );
    await expect(git(join(layout.trees, 'chat1'), ['log'])).rejects.toBeInstanceOf(
      HostedCheckoutError,
    );
    await expect(git(treeOf(layout, 'other'), ['log'])).rejects.toBeInstanceOf(HostedCheckoutError);
  });

  it('snapshots a hostile tree without running its code or following its links', async () => {
    const before = await takeGitSnapshot(tree, 'run1');
    await rm(join(tree, 'README.md'));
    await writeFile(join(tree, 'NEW.md'), 'new\n');
    await plantHostileTree();
    const changes = await gitChanges(tree, before);
    expect(changes.map((change) => `${change.change} ${change.path}`).sort()).toEqual([
      'added --upload-pack=touch pwned',
      'added .gitattributes',
      'added .gitmodules',
      'added NEW.md',
      'added line\nbreak.txt',
      'added nested/inner.txt',
      'added outside-dir',
      'added secret-link',
      'deleted README.md',
    ]);
    const after = (await git(tree, ['rev-parse', `${before}^{tree}`])).trim();
    expect(after).toBeTruthy();
    const end = await takeGitSnapshot(tree, 'run2');
    const listed = await git(tree, ['ls-tree', '-r', end]);
    expect(listed).toMatch(/^120000 blob \w+\tsecret-link$/m);
    expect(listed).toMatch(/^120000 blob \w+\toutside-dir$/m);
    expect(listed).not.toContain('.git/');
    const linked = await git(tree, ['show', `${end}:secret-link`]);
    expect(linked).toBe(join(base, 'server-secret'));
    const everything = await git(tree, ['log', '-p', '--all', '--format=%H']);
    expect(everything).not.toContain(SECRET);
    expect(await exists(join(base, 'pwned-fsmonitor'))).toBe(false);
    expect(await exists(join(base, 'pwned-hook'))).toBe(false);
  });

  it('removes the tree and its git folder but keeps the branch', async () => {
    await writeFile(join(tree, 'kept.txt'), 'x');
    await removeHostedCheckout(layout, clone, tree);
    expect(await exists(join(layout.trees, 'chat1'))).toBe(false);
    expect(await exists(join(layout.gitDirs, 'chat1'))).toBe(false);
    expect(await sh(clone, 'worktree', 'list')).not.toContain('spark/t/x');
    expect(await sh(clone, 'branch', '--list', 'spark/t/x')).toContain('spark/t/x');
  });
});
