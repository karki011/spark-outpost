import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createLock, openStaging, putInPlace, removeFolder, stagingPaths } from './placement.ts';

let base: string;
let root: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'agent-place-'));
  root = join(base, 'agents');
});
afterEach(() => rm(base, { recursive: true, force: true }));

async function folderWith(path: string, text: string) {
  await mkdir(path, { recursive: true });
  await writeFile(join(path, 'demo'), text);
}
const textIn = (path: string) => readFile(join(path, 'demo'), 'utf8');

it('moves a new version into place in one step', async () => {
  const paths = await openStaging(root, 'one');
  const final = join(root, 'kiro', '1.0');
  await folderWith(paths.unpacked, 'new');
  await putInPlace(root, paths, final);
  expect(await textIn(final)).toBe('new');
  expect(await readdir(paths.folder)).toEqual([]);
});

it('keeps a folder it replaces aside, and puts it back when the move fails', async () => {
  const paths = await openStaging(root, 'one');
  const final = join(root, 'kiro', '1.0');
  await folderWith(final, 'old');
  await expect(putInPlace(root, paths, final)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await textIn(final)).toBe('old');

  await folderWith(paths.unpacked, 'new');
  await putInPlace(root, paths, final);
  expect(await textIn(final)).toBe('new');
  expect(await textIn(paths.replaced)).toBe('old');
});

it('never installs through a link', async () => {
  const outside = join(base, 'outside');
  await mkdir(outside);
  const paths = await openStaging(root, 'one');
  await folderWith(paths.unpacked, 'new');
  await symlink(outside, join(root, 'kiro'));
  await expect(putInPlace(root, paths, join(root, 'kiro', '1.0'))).rejects.toMatchObject({
    reason: 'unexpected',
  });
  await symlink(outside, join(base, 'linked'));
  await expect(openStaging(join(base, 'linked'), 'one')).rejects.toMatchObject({
    reason: 'unexpected',
  });
  expect(await readdir(outside)).toEqual([]);
});

it('refuses an install id that names another folder', () => {
  for (const id of ['', '..', '../kiro', 'a/b', '.staging']) {
    expect(() => stagingPaths(root, id)).toThrow();
  }
});

it('removes a folder with closed folders inside, but never what a link points to', async () => {
  const outside = join(base, 'outside');
  await folderWith(outside, 'private');
  await folderWith(join(root, 'kiro', 'closed'), 'x');
  await symlink(outside, join(root, 'kiro', 'link'));
  await chmod(join(root, 'kiro', 'closed'), 0);
  await removeFolder(join(root, 'kiro'));
  expect(await readdir(root)).toEqual([]);
  await symlink(outside, join(root, 'link'));
  await removeFolder(join(root, 'link'));
  expect(await textIn(outside)).toBe('private');
});

it('runs one piece of work at a time, also after one fails', async () => {
  const lock = createLock();
  const steps: string[] = [];
  const work = (name: string, fail = false) =>
    lock(async () => {
      steps.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      steps.push(`${name} ends`);
      if (fail) throw new Error(name);
      return name;
    });
  const results = await Promise.allSettled([work('one', true), work('two')]);
  expect(results.map(({ status }) => status)).toEqual(['rejected', 'fulfilled']);
  expect(steps).toEqual(['one starts', 'one ends', 'two starts', 'two ends']);
});
