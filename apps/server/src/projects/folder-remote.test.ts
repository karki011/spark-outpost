import { chmod, mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { folderRepo } from './folder-remote.ts';

type Answer = { code: number; stdout: string } | Error;

function fakeGit(answers: Record<string, Answer>) {
  return async (_root: string, args: string[]) => {
    const answer = answers[args.join(' ')];
    if (!answer) throw new Error(`unexpected git ${args.join(' ')}`);
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

const ORIGIN = { code: 0, stdout: 'https://github.com/acme/api.git\n' };

describe('reading a folder’s repository', () => {
  let root = '';
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'folder-remote-'));
  });

  it('reads the origin remote', async () => {
    const git = fakeGit({
      remote: { code: 0, stdout: 'upstream\norigin\n' },
      'config --get remote.upstream.url': { code: 0, stdout: 'https://github.com/octo/api.git' },
      'config --get remote.origin.url': ORIGIN,
    });
    const found = await folderRepo(root, git);
    expect(found).toMatchObject({ kind: 'repo', remote: 'origin', repo: { owner: 'acme' } });
  });

  it('says none only when git confirms there is no usable remote', async () => {
    expect(await folderRepo(root, fakeGit({ remote: { code: 0, stdout: '' } }))).toEqual({
      kind: 'none',
    });
    const unset = fakeGit({
      remote: { code: 0, stdout: 'origin\n' },
      'config --get remote.origin.url': { code: 1, stdout: '' },
    });
    expect(await folderRepo(root, unset)).toEqual({ kind: 'none' });
  });

  it('is unknown when a remote URL read fails or times out', async () => {
    const failed = fakeGit({
      remote: { code: 0, stdout: 'origin\n' },
      'config --get remote.origin.url': { code: 128, stdout: '' },
    });
    expect(await folderRepo(root, failed)).toEqual({ kind: 'unknown' });
    const thrown = fakeGit({
      remote: { code: 0, stdout: 'origin\n' },
      'config --get remote.origin.url': new Error('timed out'),
    });
    expect(await folderRepo(root, thrown)).toEqual({ kind: 'unknown' });
  });

  it('is unknown when listing remotes fails', async () => {
    expect(await folderRepo(root, fakeGit({ remote: { code: 128, stdout: '' } }))).toEqual({
      kind: 'unknown',
    });
  });

  it('is missing when the folder is gone', async () => {
    expect(await folderRepo(join(root, 'gone'), fakeGit({}))).toEqual({ kind: 'missing' });
  });

  const permissionsIgnored = process.platform === 'win32' || process.getuid?.() === 0;

  it.skipIf(permissionsIgnored)(
    'is unknown, not missing, when the folder can’t be reached',
    async () => {
      const locked = join(root, 'locked');
      await mkdir(join(locked, 'api'), { recursive: true });
      await chmod(locked, 0o000);
      try {
        expect(await folderRepo(join(locked, 'api'), fakeGit({}))).toEqual({ kind: 'unknown' });
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );
});
