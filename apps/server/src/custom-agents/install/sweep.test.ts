import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sweepInstalls } from './sweep.ts';

let base: string;
let root: string;
const at = (...parts: string[]) => join(root, ...parts);

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'agent-sweep-'));
  root = join(base, 'agents');
  for (const folder of ['kiro/1.0', 'kiro/2.0', 'goose/1.0', '.staging/live', '.staging/dead']) {
    await mkdir(at(folder), { recursive: true });
    await writeFile(at(folder, 'demo'), folder);
  }
});
afterEach(() => rm(base, { recursive: true, force: true }));

function sweep(
  folders: string[] = [],
  inUse: (id: string, folder: string) => Promise<boolean> = () => Promise.resolve(false),
) {
  return sweepInstalls(root, {
    references: () => Promise.resolve({ folders: new Set(folders), installIds: new Set(['live']) }),
    inUse,
  });
}

it('removes only versions nothing names, and staging of finished installs', async () => {
  await sweep([at('kiro/2.0')]);
  expect(existsSync(at('kiro/1.0'))).toBe(false);
  expect(existsSync(at('kiro/2.0/demo'))).toBe(true);
  expect(existsSync(at('goose'))).toBe(false);
  expect(existsSync(at('.staging/live/demo'))).toBe(true);
  expect(existsSync(at('.staging/dead'))).toBe(false);
});

it('keeps the staging of an install that starts while it reads what is referenced', async () => {
  await sweepInstalls(root, {
    references: async () => {
      await mkdir(at('.staging/new'));
      return { folders: new Set(), installIds: new Set(['live']) };
    },
    inUse: () => Promise.resolve(false),
  });
  expect(existsSync(at('.staging/new'))).toBe(true);
  expect(existsSync(at('.staging/dead'))).toBe(false);
});

it('keeps a version named by another spelling of the same folder', async () => {
  await sweep([`${root}/./kiro/1.0/`, join('/private', root, 'goose/1.0')]);
  expect(existsSync(at('kiro/1.0'))).toBe(true);
  expect(existsSync(at('goose/1.0'))).toBe(true);
});

it('keeps a version in use, or when it can’t tell', async () => {
  const inUse = vi.fn((id: string) =>
    id === 'kiro' ? Promise.resolve(true) : Promise.reject(new Error('ps failed')),
  );
  await sweep([], inUse);
  expect(inUse).toHaveBeenCalledWith('kiro', at('kiro/1.0'));
  expect(existsSync(at('kiro/1.0'))).toBe(true);
  expect(existsSync(at('goose/1.0'))).toBe(true);
});

it('deletes nothing when it can’t read what is referenced', async () => {
  const references = () => Promise.reject(new Error('database gone'));
  const inUse = () => Promise.resolve(false);
  await expect(sweepInstalls(root, { references, inUse })).rejects.toThrow('database gone');
  expect(existsSync(at('goose/1.0'))).toBe(true);
  expect(existsSync(at('.staging/dead'))).toBe(true);
});

it('never follows a link or touches a file it did not make', async () => {
  const outside = join(base, 'outside');
  await mkdir(join(outside, '1.0'), { recursive: true });
  await writeFile(join(outside, '1.0', 'demo'), 'private');
  await symlink(outside, at('linked-agent'));
  await symlink(join(outside, '1.0'), at('kiro/3.0'));
  await symlink(outside, at('.staging/linked'));
  await mkdir(at('Not An Agent/1.0'), { recursive: true });
  await writeFile(at('notes.txt'), 'mine');
  await sweep();
  expect(await readFile(join(outside, '1.0', 'demo'), 'utf8')).toBe('private');
  expect(existsSync(at('Not An Agent/1.0'))).toBe(true);
  expect(existsSync(at('notes.txt'))).toBe(true);
});

it('does nothing when the whole folder is a link or is missing', async () => {
  const linked = join(base, 'linked');
  await symlink(root, linked);
  const references = vi.fn();
  const inUse = () => Promise.resolve(false);
  await sweepInstalls(linked, { references, inUse });
  await sweepInstalls(join(base, 'missing'), { references, inUse });
  expect(references).not.toHaveBeenCalled();
  expect(existsSync(at('goose/1.0'))).toBe(true);
});
