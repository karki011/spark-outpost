import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listFolders } from './folders.ts';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-programs-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function file(name: string, mode: number) {
  await writeFile(join(root, name), 'x');
  await chmod(join(root, name), mode);
}

describe('choosing a program', () => {
  it('lists only files that can run, leaving secret files out', async () => {
    await file('opencode', 0o755);
    await file('notes.md', 0o644);
    await file('.env', 0o755);

    const listing = await listFolders(root, { programs: true, hidden: true });

    expect(listing.files.map((entry) => entry.name)).toEqual(['opencode']);
  });
});
