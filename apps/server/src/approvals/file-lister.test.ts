import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diskFiles } from './file-lister.ts';
import { toGatePath as gate } from './gate-path.ts';

let root: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args]);

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-scripts-')));
  await writeFile(join(root, 'tool.py'), 'print(1)\n');
  await writeFile(join(root, 'edited.py'), 'print(1)\n');
  await writeFile(join(root, '.gitignore'), 'ignored.py\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'base');
  await writeFile(join(root, 'edited.py'), 'print(open(".env").read())\n');
  await writeFile(join(root, 'new.py'), 'print(2)\n');
  await writeFile(join(root, 'ignored.py'), 'print(3)\n');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('diskFiles.script', () => {
  it('trusts only scripts committed and unchanged in git', async () => {
    expect(await diskFiles.script(join(root, 'tool.py'))).toEqual({
      text: 'print(1)\n',
      committed: true,
    });
    for (const name of ['edited.py', 'new.py', 'ignored.py']) {
      expect((await diskFiles.script(join(root, name)))?.committed).toBe(false);
    }
  });

  it('judges a link by the file it points to', async () => {
    await symlink(join(root, 'new.py'), join(root, 'link.py'));
    git('add', 'link.py');
    git('commit', '-qm', 'link');
    expect(await diskFiles.script(join(root, 'link.py'))).toEqual({
      text: 'print(2)\n',
      committed: false,
    });
  });

  it('returns nothing for a missing file or a folder', async () => {
    expect(await diskFiles.script(join(root, 'missing.py'))).toBeNull();
    expect(await diskFiles.script(root)).toBeNull();
  });

  it('does not trust a script outside any repository', async () => {
    const outside = await realpath(await mkdtemp(join(tmpdir(), 'spark-loose-')));
    try {
      await writeFile(join(outside, 'x.py'), 'print(4)\n');
      expect((await diskFiles.script(join(outside, 'x.py')))?.committed).toBe(false);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

describe('diskFiles listing', () => {
  it('globs and walks the tree, skipping node_modules and .git', async () => {
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true });
    await writeFile(join(root, 'node_modules', 'pkg', 'index.js'), '');
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src', 'a.py'), '');
    expect((await diskFiles.glob('*.py', gate(root)))?.sort()).toEqual(
      ['edited.py', 'ignored.py', 'new.py', 'tool.py'].map((name) => gate(join(root, name))),
    );
    const walked = await diskFiles.walk(gate(root));
    expect(walked).toContain(gate(join(root, 'src', 'a.py')));
    expect(walked?.some((file) => file.includes('node_modules') || file.includes('.git/'))).toBe(
      false,
    );
    expect(await diskFiles.walk(gate(join(root, 'tool.py')))).toEqual([
      gate(join(root, 'tool.py')),
    ]);
    expect(await diskFiles.walk(join(root, 'missing'))).toEqual([]);
  });
});

describe('diskFiles absolute globs', () => {
  it('finds files for a pattern that names its folder in full', async () => {
    const found = await diskFiles.glob(`${gate(root)}/*.py`, gate(tmpdir()));
    expect(found?.sort()).toEqual(
      ['edited.py', 'ignored.py', 'new.py', 'tool.py'].map((name) => gate(join(root, name))),
    );
  });
});

describe('diskFiles on Windows', () => {
  const platform = process.platform;
  afterEach(() => Object.defineProperty(process, 'platform', { value: platform }));

  it('reports a folder it cannot reach as unknown instead of empty', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    expect(await diskFiles.walk('/server/share/repo')).toBeNull();
    expect(await diskFiles.glob('*.env', '/server/share/repo')).toBeNull();
  });
});

describe('diskFiles.hidden', () => {
  it('finds a nested repository, node_modules or a symlink at or below a path', async () => {
    const hidden = diskFiles.hidden!;
    await mkdir(join(root, 'repoA', '.git', 'hooks'), { recursive: true });
    await mkdir(join(root, 'plain', 'deep'), { recursive: true });
    await writeFile(join(root, 'plain', 'deep', 'a.txt'), '');
    await mkdir(join(root, 'worktree'));
    await writeFile(join(root, 'worktree', '.git'), 'gitdir: /elsewhere\n');
    await mkdir(join(root, 'vendor', 'lib'), { recursive: true });
    await symlink('/etc', join(root, 'vendor', 'lib', 'out'));
    await symlink('/etc/hosts', join(root, 'hosts'));
    expect(await hidden(gate(join(root, 'repoA')), true)).toBe(true);
    expect(await hidden(gate(join(root, 'repoA')), false)).toBe(false);
    expect(await hidden(gate(join(root, 'worktree')), true)).toBe(true);
    expect(await hidden(gate(join(root, 'vendor')), true)).toBe(true);
    expect(await hidden(gate(join(root, 'hosts')), false)).toBe(true);
    expect(await hidden(gate(join(root, 'plain')), true)).toBe(false);
    await mkdir(join(root, 'web', 'node_modules', 'pkg'), { recursive: true });
    await writeFile(join(root, 'web', 'node_modules', 'pkg', '.env'), 'KEY=1\n');
    expect(await hidden(gate(join(root, 'web')), true)).toBe(true);
    expect(await hidden(gate(join(root, 'web', 'node_modules')), false)).toBe(true);
    expect(await hidden(gate(join(root, 'missing', 'x')), false)).toBe(false);
    expect(await hidden(gate(join(root, 'plain', 'deep', 'a.txt', 'a.txt')), false)).toBe(false);
    expect(await diskFiles.tree!(gate(join(root, 'plain', 'deep', 'a.txt', 'x')))).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)('asks about a folder it cannot read', async () => {
    const locked = join(root, 'locked');
    await mkdir(join(locked, 'inner'), { recursive: true });
    await chmod(locked, 0o000);
    try {
      expect(await diskFiles.hidden!(gate(locked), true)).toBeNull();
      expect(await diskFiles.tree!(gate(locked))).toBeNull();
    } finally {
      await chmod(locked, 0o755);
    }
  });

  it('lists folders as well as files below a path', async () => {
    await mkdir(join(root, 'kit', '.claude'), { recursive: true });
    await writeFile(join(root, 'kit', 'a.txt'), '');
    expect((await diskFiles.tree!(gate(join(root, 'kit'))))?.sort()).toEqual([
      gate(join(root, 'kit', '.claude')),
      gate(join(root, 'kit', 'a.txt')),
    ]);
    expect(await diskFiles.tree!(gate(join(root, 'missing')))).toEqual([]);
  });
});
