import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Queryable } from '../../persistence/db.ts';
import { folderUse, listProcesses, namesFolder } from './folder-use.ts';

const database = (busy: boolean) =>
  ({ query: async () => ({ rows: [{ busy }] }) }) as unknown as Queryable;

const FOLDER = '/data/agents/kiro/3.10.2';

describe('folders in use', () => {
  it('matches a program in the folder, not a version that only starts the same', () => {
    expect(namesFolder(`${FOLDER}/kiro-cli ${FOLDER}/kiro-cli acp`, FOLDER)).toBe(true);
    expect(namesFolder(`node --root ${FOLDER}`, FOLDER)).toBe(true);
    expect(namesFolder(`${FOLDER}1/kiro-cli acp`, FOLDER)).toBe(false);
    expect(namesFolder(`${FOLDER}1/kiro-cli --old ${FOLDER}/x`, FOLDER)).toBe(true);
  });

  it('counts a running chat, a live process and a failed look as in use', async () => {
    expect(await folderUse(database(true), async () => '')('kiro', FOLDER)).toBe(true);
    expect(await folderUse(database(false), async () => `${FOLDER}/kiro`)('kiro', FOLDER)).toBe(
      true,
    );
    expect(await folderUse(database(false), async () => null)('kiro', FOLDER)).toBe(true);
    expect(
      await folderUse(database(false), () => Promise.reject(new Error('no ps')))('kiro', FOLDER),
    ).toBe(true);
    expect(await folderUse(database(false), async () => '/bin/zsh')('kiro', FOLDER)).toBe(false);
  });

  it.skipIf(process.platform !== 'darwin')(
    'sees a real program running from the folder until it ends',
    async () => {
      const folder = await realpath(await mkdtemp(join(tmpdir(), 'spark-use-')));
      const inUse = folderUse(database(false), listProcesses);
      await copyFile('/bin/sh', join(folder, 'agent'));
      const child = spawn(join(folder, 'agent'), ['-c', 'read line'], {
        stdio: ['pipe', 'ignore', 'ignore'],
      });
      try {
        await once(child, 'spawn');
        expect(await inUse('kiro', folder)).toBe(true);
      } finally {
        const ended = once(child, 'exit');
        child.kill('SIGKILL');
        await ended;
      }
      expect(await inUse('kiro', folder)).toBe(false);
      await rm(folder, { recursive: true, force: true });
    },
  );
});
