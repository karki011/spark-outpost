import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApprovalRequest } from './decide.ts';
import { readGrantedCommand } from './readable-real.ts';

let base = '';
let copy = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'spark-readable-'));
  copy = join(base, 'copy');
  await mkdir(join(copy, 'repo', 'src'), { recursive: true });
  await mkdir(join(base, 'outside'));
  await writeFile(join(copy, 'repo', 'a.ts'), 'x');
  await writeFile(join(base, 'outside', 'secret.txt'), 'x');
  await symlink(join(base, 'outside'), join(copy, 'repo', 'link'));
  await symlink(join(base, 'outside', 'secret.txt'), join(copy, 'repo', 'file-link'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

function request(command: string | null, paths: string[] = []): ApprovalRequest {
  return {
    toolCallId: 't',
    rpcId: null,
    kind: command ? 'execute' : 'other',
    toolKind: command ? 'execute' : 'read',
    title: command ?? 'Read',
    command,
    cwd: join(base, 'project'),
    paths,
    diffs: [],
    options: [],
    roots: [{ path: join(base, 'project'), ignore: [] }],
    home: '/Users/me',
  };
}

async function grant(given: ApprovalRequest) {
  return (await readGrantedCommand(given, [copy], false)).request.readable;
}

describe('a readable folder’s grant', () => {
  it('holds for paths inside it, a missing file and a glob included', async () => {
    expect(await grant(request(`cat ${copy}/repo/a.ts`))).toEqual([copy]);
    expect(await grant(request(`cat ${copy}/repo/missing.ts`))).toEqual([copy]);
    expect(await grant(request(`ls ${copy}/repo/*.ts`))).toEqual([copy]);
    expect(await grant(request(null, [join(copy, 'repo', 'a.ts')]))).toEqual([copy]);
  });

  it('holds when the folder itself is reached through a link, compared by real path', async () => {
    const real = await realpath(copy);
    expect(await grant(request(`cat ${real}/repo/a.ts`))).toEqual([copy]);
  });

  it('is dropped for a symlink that leads out of the folder', async () => {
    expect(await grant(request(`grep -rn x ${copy}/repo/link`))).toEqual([]);
    expect(await grant(request(`cat ${copy}/repo/link/secret.txt`))).toEqual([]);
    expect(await grant(request(`cat ${copy}/repo/file-link`))).toEqual([]);
    expect(await grant(request(`cat < ${copy}/repo/file-link`))).toEqual([]);
    expect(await grant(request(null, [join(copy, 'repo', 'file-link')]))).toEqual([]);
  });

  it('is dropped for a lister that follows links inside the folder', async () => {
    expect(await grant(request(`find -L ${copy}/repo`))).toEqual([]);
    expect(await grant(request(`ls -LR ${copy}/repo`))).toEqual([]);
    expect(await grant(request(`tree -l ${copy}/repo`))).toEqual([]);
    expect(await grant(request(`ls -la ${copy}/repo`))).toEqual([copy]);
  });

  it('is dropped for a missing path that climbs through a link', async () => {
    expect(await grant(request(`cat ${copy}/repo/link/../missing`))).toEqual([]);
  });

  it('is left alone for commands that do not reach the folder', async () => {
    const plain = request('git status');
    expect((await readGrantedCommand(plain, [copy], false)).request).toEqual({
      ...plain,
      readable: [copy],
    });
  });
});
