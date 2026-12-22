import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installPrograms } from './install-programs.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'spark-programs-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function program(name: string, mode: number) {
  await writeFile(join(folder, name), '#!/bin/sh\n');
  await chmod(join(folder, name), mode);
}

describe('programs that run packages', () => {
  it('finds npx and uvx only on the login PATH, and only when they can run', async () => {
    await program('npx', 0o755);
    await program('uvx', 0o644);

    expect(await installPrograms(`/nowhere:${folder}`)).toEqual(new Set(['npx']));
    await chmod(join(folder, 'uvx'), 0o755);
    expect(await installPrograms(folder)).toEqual(new Set(['npx', 'uvx']));
    expect(await installPrograms('/nowhere')).toEqual(new Set());
  });

  it('ignores a missing PATH and folders that are not absolute', async () => {
    await program('npx', 0o755);

    expect(await installPrograms(null)).toEqual(new Set());
    expect(await installPrograms('.:bin')).toEqual(new Set());
  });
});
