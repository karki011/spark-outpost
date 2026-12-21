import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  entriesAt,
  fileFate,
  sameContent,
  sameEntryIn,
  sameEntryWhen,
  worktreeEntries,
} from './revert-checks.ts';

const same = (left: string | null, right: string | null) => left === right;

describe('what a whole-run revert does with one file', () => {
  it('restores a file still exactly as the run left it', () => {
    expect(fileFate({ current: 'end', original: 'start', ended: 'end' }, same)).toBe('restore');
  });

  it('skips a file changed after the run', () => {
    expect(fileFate({ current: 'later', original: 'start', ended: 'end' }, same)).toBe('skip');
  });

  it('skips a file the run changed and something deleted after it', () => {
    expect(fileFate({ current: null, original: 'start', ended: 'end' }, same)).toBe('skip');
  });

  it('leaves a file the run added and something deleted after it', () => {
    expect(fileFate({ current: null, original: null, ended: 'end' }, same)).toBe('already');
  });

  it('leaves a file already back to how it was before the run', () => {
    expect(fileFate({ current: 'start', original: 'start', ended: 'end' }, same)).toBe('already');
  });

  it('restores when the run’s end is unknown', () => {
    expect(fileFate({ current: 'later', original: 'start', ended: undefined }, same)).toBe(
      'restore',
    );
  });
});

describe('comparing file contents', () => {
  it('treats two missing files as the same and a missing file as different from any', () => {
    expect(sameContent(null, null)).toBe(true);
    expect(sameContent(null, Buffer.from(''))).toBe(false);
    expect(sameContent(Buffer.from('a'), Buffer.from('a'))).toBe(true);
  });
});

describe('comparing git entries', () => {
  const plain = { mode: '100644', blob: 'abc' };
  const executable = { mode: '100755', blob: 'abc' };

  it('tells a mode change apart when git tracks modes', () => {
    expect(sameEntryWhen(true)(plain, executable)).toBe(false);
    expect(sameEntryWhen(true)(plain, { ...plain })).toBe(true);
    expect(sameEntryWhen(true)(plain, null)).toBe(false);
  });

  it('ignores the executable bit when git does not track modes', () => {
    expect(sameEntryWhen(false)(plain, executable)).toBe(true);
    expect(sameEntryWhen(false)(plain, { ...plain, blob: 'def' })).toBe(false);
  });

  it('reads a chmod in the working folder against the committed entry', async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-entries-')));
    try {
      const git = (...args: string[]) =>
        execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args]);
      git('init', '-q');
      git('config', 'core.fileMode', 'true');
      await writeFile(path.join(root, 'run.sh'), 'echo hi\n');
      git('add', '-A');
      git('commit', '-qm', 'base');
      await chmod(path.join(root, 'run.sh'), 0o755);
      const files = [{ path: 'run.sh', change: 'modified' as const }];
      const committed = (await entriesAt(root, 'HEAD', files)).get('run.sh') ?? null;
      const working = (await worktreeEntries(root, files)).get('run.sh') ?? null;
      expect(committed?.mode).toBe('100644');
      expect(working?.mode).toBe('100755');
      expect(working?.blob).toBe(committed?.blob);
      expect((await sameEntryIn(root))(committed, working)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
