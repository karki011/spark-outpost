import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveRunBase, revertBase } from './run-base.ts';
import { gitChanges, revertGitChanges, takeGitEndSnapshot, takeGitSnapshot } from './snapshot.ts';

let scratch: string;
let upstream: string;
let clone: string;

const AUTHOR = ['-c', 'user.email=t@t', '-c', 'user.name=t'];

function git(root: string, ...args: string[]): string {
  return execFileSync('git', ['-C', root, ...AUTHOR, ...args], { encoding: 'utf8' }).trim();
}

function gitAt(offsetSeconds: number, root: string, ...args: string[]): string {
  const at = `@${Math.floor(Date.now() / 1000) + offsetSeconds} +0000`;
  return execFileSync('git', ['-C', root, ...AUTHOR, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at },
  }).trim();
}

async function write(root: string, relative: string, text: string): Promise<void> {
  const target = join(root, relative);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text);
}

async function commitAll(root: string, message: string): Promise<void> {
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', message);
}

async function landUpstream(): Promise<void> {
  for (let index = 0; index < 40; index += 1) {
    await write(
      upstream,
      `tools/design-system-mcp/file-${index}.ts`,
      `export const n = ${index};\n`,
    );
  }
  await rm(join(upstream, '.archived'), { recursive: true, force: true });
  await write(upstream, 'vitest.config.ts', 'export default { upstream: true };\n');
  await commitAll(upstream, 'newer main');
}

async function changedPaths(ref: string, stacked: string[] = []): Promise<string[]> {
  const base = await liveRunBase(clone, ref, stacked);
  return (await gitChanges(clone, base)).map((change) => `${change.change} ${change.path}`).sort();
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-run-base-')));
  upstream = join(scratch, 'upstream');
  clone = join(scratch, 'clone');
  await mkdir(upstream);
  git(upstream, 'init', '-q', '-b', 'main');
  await write(upstream, 'app.ts', 'one\n');
  await write(upstream, '.archived/Makefile', 'all:\n');
  await write(upstream, 'vitest.config.ts', 'export default {};\n');
  await commitAll(upstream, 'base');
  execFileSync('git', ['clone', '-q', upstream, clone]);
  git(clone, 'config', 'remote.origin.followRemoteHEAD', 'never');
  git(clone, 'checkout', '-q', '-b', 'spark/chat');
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe(
  'a run’s own changes when the agent updates the branch from its base',
  { timeout: 30_000 },
  () => {
    it('leaves out upstream changes brought in by a fetch and fast-forward', async () => {
      const ref = await takeGitSnapshot(clone, 'run-ff');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'merge', '-q', '--ff-only', 'origin/main');
      await write(clone, 'app.ts', 'two\n');
      expect(await changedPaths(ref)).toEqual(['modified app.ts']);
    });

    it('leaves out upstream changes when the agent rebases its own commit onto newer main', async () => {
      const ref = await takeGitSnapshot(clone, 'run-rebase');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'rebase', '-q', 'origin/main');
      await write(clone, 'app.ts', 'two\n');
      expect(await changedPaths(ref)).toEqual(['added feature.ts', 'modified app.ts']);
    });

    it('keeps work that was uncommitted before the run out of the count after a fast-forward', async () => {
      await write(clone, 'notes.md', 'mine\n');
      const ref = await takeGitSnapshot(clone, 'run-dirty');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'merge', '-q', '--ff-only', 'origin/main');
      await write(clone, 'app.ts', 'two\n');
      expect(await changedPaths(ref)).toEqual(['modified app.ts']);
    });

    it('still counts the agent’s own commits after its branch is pushed', async () => {
      const ref = await takeGitSnapshot(clone, 'run-pushed');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      git(clone, 'push', '-q', 'origin', 'spark/chat');
      git(clone, 'fetch', '-q', 'origin');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('still counts its own commit after a branch known to be stacked on it starts from it', async () => {
      const ref = await takeGitSnapshot(clone, 'run-parent');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      git(clone, 'push', '-q', 'origin', 'spark/chat');
      git(clone, 'checkout', '-q', '-b', 'spark/stacked');
      await write(clone, 'later.ts', 'export const later = 2;\n');
      await commitAll(clone, 'stacked work');
      git(clone, 'push', '-q', 'origin', 'spark/stacked');
      git(clone, 'checkout', '-q', 'spark/chat');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
      expect(await changedPaths(ref, ['spark/stacked'])).toEqual(['added feature.ts']);
    });

    it('leaves out a commit this worktree made on another branch', async () => {
      const ref = await takeGitSnapshot(clone, 'run-other-branch');
      git(clone, 'checkout', '-q', 'main');
      await write(clone, 'upstream.ts', 'export const upstream = 1;\n');
      await commitAll(clone, 'upstream work');
      git(clone, 'checkout', '-q', 'spark/chat');
      git(clone, 'merge', '-q', '--no-edit', 'main');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('leaves out upstream changes after a fast-forward with no remote HEAD', async () => {
      const ref = await takeGitSnapshot(clone, 'run-ff-no-head');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'remote', 'set-head', 'origin', '-d');
      git(clone, 'merge', '-q', '--ff-only', 'origin/main');
      expect(git(clone, 'for-each-ref', 'refs/remotes/origin/HEAD')).toBe('');
      expect(await changedPaths(ref)).toEqual([]);
    });

    it('leaves out upstream changes when upstream moved on after the fast-forward', async () => {
      const ref = await takeGitSnapshot(clone, 'run-ff-behind');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'remote', 'set-head', 'origin', '-d');
      git(clone, 'merge', '-q', '--ff-only', 'origin/main');
      await write(upstream, 'tools/design-system-mcp/later.ts', 'export const later = 1;\n');
      await commitAll(upstream, 'even newer main');
      git(clone, 'fetch', '-q', 'origin');
      expect(git(clone, 'for-each-ref', 'refs/remotes/origin/HEAD')).toBe('');
      expect(await changedPaths(ref)).toEqual([]);
    });

    it('still counts its own commit after a sub-agent rebases its worktree branch onto it', async () => {
      const ref = await takeGitSnapshot(clone, 'run-sub-agent');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      git(clone, 'push', '-q', '-u', 'origin', 'spark/chat');
      const second = join(scratch, 'sub-agent');
      git(clone, 'worktree', 'add', '-q', second, '-b', 'sub-agent/slice', 'origin/main');
      await write(second, 'slice.ts', 'export const slice = 2;\n');
      await commitAll(second, 'sub-agent work');
      git(second, 'rebase', '-q', 'spark/chat');
      git(second, 'push', '-q', '-u', 'origin', 'sub-agent/slice');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('still counts its own work after it merged the base and a sub-agent branched off', async () => {
      const ref = await takeGitSnapshot(clone, 'run-merged-base');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'merge', '-q', '--no-ff', '-m', 'merge base', 'origin/main');
      const second = join(scratch, 'sub-agent-merged');
      git(clone, 'worktree', 'add', '-q', second, '-b', 'sub-agent/after-merge', 'origin/main');
      await write(second, 'slice.ts', 'export const slice = 2;\n');
      await commitAll(second, 'sub-agent work');
      git(second, 'rebase', '-q', 'spark/chat');
      git(second, 'push', '-q', '-u', 'origin', 'sub-agent/after-merge');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('still counts its own commit after a pull with rebase and a sub-agent branch', async () => {
      const ref = await takeGitSnapshot(clone, 'run-pull-rebase');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'pull', '-q', '--rebase', 'origin', 'main');
      const second = join(scratch, 'sub-agent-pulled');
      git(clone, 'worktree', 'add', '-q', second, '-b', 'sub-agent/after-pull', 'origin/main');
      await write(second, 'slice.ts', 'export const slice = 2;\n');
      await commitAll(second, 'sub-agent work');
      git(second, 'rebase', '-q', 'spark/chat');
      git(second, 'push', '-q', '-u', 'origin', 'sub-agent/after-pull');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('still counts its own commit after a conflicted rebase was continued', async () => {
      const ref = await takeGitSnapshot(clone, 'run-rebase-continue');
      await write(clone, 'vitest.config.ts', 'export default { chat: true };\n');
      await commitAll(clone, 'agent work');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      try {
        git(clone, 'rebase', 'origin/main');
      } catch {
        await write(clone, 'vitest.config.ts', 'export default { chat: true, upstream: true };\n');
        git(clone, 'add', '-A');
        git(clone, '-c', 'core.editor=true', 'rebase', '--continue');
      }
      expect(git(clone, 'log', '-g', '--format=%gs', 'HEAD')).toContain('rebase (continue)');
      const second = join(scratch, 'sub-agent-continued');
      git(clone, 'worktree', 'add', '-q', second, '-b', 'sub-agent/after-continue', 'origin/main');
      await write(second, 'slice.ts', 'export const slice = 2;\n');
      await commitAll(second, 'sub-agent work');
      git(second, 'rebase', '-q', 'spark/chat');
      git(second, 'push', '-q', '-u', 'origin', 'sub-agent/after-continue');
      expect(await changedPaths(ref)).toEqual(['modified vitest.config.ts']);
    });

    it('still counts work committed on a branch the chat cut from newer main', async () => {
      const ref = await takeGitSnapshot(clone, 'run-cut-from-main');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'checkout', '-q', '-b', 'slice/one', 'origin/main');
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'agent work');
      git(clone, 'push', '-q', '-u', 'origin', 'slice/one');
      const second = join(scratch, 'sub-agent-cut');
      git(clone, 'worktree', 'add', '-q', second, '-b', 'slice/two', 'origin/main');
      await write(second, 'slice.ts', 'export const slice = 2;\n');
      await commitAll(second, 'sub-agent work');
      git(second, 'rebase', '-q', 'slice/one');
      git(second, 'push', '-q', '-u', 'origin', 'slice/two');
      expect(await changedPaths(ref)).toEqual(['added feature.ts']);
    });

    it('leaves out main merged into a branch that was already ahead of it', async () => {
      await write(clone, 'feature.ts', 'export const feature = 1;\n');
      await commitAll(clone, 'earlier chat work');
      const ref = await takeGitSnapshot(clone, 'run-ahead');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'merge', '-q', '--no-edit', 'origin/main');
      await write(clone, 'app.ts', 'two\n');
      expect(await changedPaths(ref)).toEqual(['modified app.ts']);
    });

    it('counts everything against the snapshot when the branch did not move', async () => {
      const ref = await takeGitSnapshot(clone, 'run-still');
      await write(clone, 'app.ts', 'two\n');
      await rm(join(clone, '.archived'), { recursive: true });
      expect(await changedPaths(ref)).toEqual(['deleted .archived/Makefile', 'modified app.ts']);
    });

    it('reverts only the agent’s edit and keeps the newer main', async () => {
      const ref = await takeGitSnapshot(clone, 'run-revert');
      await landUpstream();
      git(clone, 'fetch', '-q', 'origin');
      git(clone, 'merge', '-q', '--ff-only', 'origin/main');
      await write(clone, 'vitest.config.ts', 'export default { agent: true };\n');
      const base = await liveRunBase(clone, ref);
      await revertGitChanges(clone, base, await gitChanges(clone, base));
      expect(await readFile(join(clone, 'vitest.config.ts'), 'utf8')).toBe(
        'export default { upstream: true };\n',
      );
      expect(git(clone, 'status', '--porcelain')).toBe('');
    });
  },
);

describe('what a revert restores when main is pulled in', { timeout: 30_000 }, () => {
  async function revertView(ref: string, end: string) {
    const base = await revertBase(clone, ref, null, end);
    const changes = await gitChanges(clone, base, end);
    return {
      paths: changes.map((change) => `${change.change} ${change.path}`).sort(),
      app: git(clone, 'show', `${base}:app.ts`),
    };
  }

  async function pullMain(): Promise<void> {
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'merge', '-q', '--no-edit', 'origin/main');
  }

  it('still leaves out main pulled in during the run', async () => {
    const ref = await takeGitSnapshot(clone, 'revert-during');
    await landUpstream();
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'merge', '-q', '--ff-only', 'origin/main');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-during', ref);
    expect((await revertView(ref, end)).paths).toEqual(['modified app.ts']);
  });

  it('restores the run’s files to before the run after main is pulled in later', async () => {
    const ref = await takeGitSnapshot(clone, 'revert-after');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-after', ref);
    await commitAll(clone, 'agent work');
    await write(upstream, 'app.ts', 'upstream\n');
    await landUpstream();
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'merge', '-q', '--no-edit', '-X', 'ours', 'origin/main');
    expect(await revertView(ref, end)).toEqual({ paths: ['modified app.ts'], app: 'one' });
  });

  it('leaves out a later import that was itself reverted', async () => {
    const ref = await takeGitSnapshot(clone, 'revert-undone');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-undone', ref);
    await commitAll(clone, 'agent work');
    await landUpstream();
    await pullMain();
    git(clone, 'revert', '--no-edit', '-m', '1', 'HEAD');
    expect((await revertView(ref, end)).paths).toEqual(['modified app.ts']);
  });

  async function branchAheadOfMain(): Promise<void> {
    await write(clone, 'feature.ts', 'export const feature = 1;\n');
    git(clone, 'add', '-A');
    gitAt(-120, clone, 'commit', '-qm', 'earlier chat work');
  }

  it('leaves out main merged during the run when the branch was ahead of it', async () => {
    await branchAheadOfMain();
    const ref = await takeGitSnapshot(clone, 'revert-ahead');
    await landUpstream();
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'merge', '-q', '--no-edit', 'origin/main');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-ahead', ref);
    expect((await revertView(ref, end)).paths).toEqual(['modified app.ts']);
  });

  it('tells main merged during the run from main merged after it by the branch’s history', async () => {
    await branchAheadOfMain();
    const ref = await takeGitSnapshot(clone, 'revert-history');
    await landUpstream();
    git(clone, 'fetch', '-q', 'origin');
    gitAt(-60, clone, 'merge', '-q', '--no-edit', 'origin/main');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-history', ref);
    git(clone, 'add', '-A');
    gitAt(60, clone, 'commit', '-qm', 'agent work');
    for (let index = 0; index < 12; index += 1) {
      await write(upstream, `later-${index}.ts`, `export const n = ${index};\n`);
      await commitAll(upstream, `later ${index}`);
    }
    git(clone, 'fetch', '-q', 'origin');
    gitAt(120, clone, 'merge', '-q', '--no-edit', 'origin/main');
    expect(await revertView(ref, end)).toEqual({ paths: ['modified app.ts'], app: 'one' });
  });

  it('keeps main pulled in during the run when more of main arrives later', async () => {
    const ref = await takeGitSnapshot(clone, 'revert-both');
    await landUpstream();
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'merge', '-q', '--ff-only', 'origin/main');
    await write(clone, 'app.ts', 'two\n');
    const end = await takeGitEndSnapshot(clone, 'revert-both', ref);
    await commitAll(clone, 'agent work');
    await write(upstream, 'later.ts', 'export const later = 1;\n');
    await commitAll(upstream, 'even newer main');
    await pullMain();
    expect((await revertView(ref, end)).paths).toEqual(['modified app.ts']);
  });
});
