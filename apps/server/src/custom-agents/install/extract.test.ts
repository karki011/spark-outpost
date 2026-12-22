import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCommand, type RunCommand } from '../../setup/command.ts';
import type { EntryKind } from './archive-format.ts';
import {
  ZIP_LINK,
  bzip2Tar,
  gzipTar,
  zipOf,
  type TarItem,
  type ZipItem,
} from './crafted-archives.fixture.ts';
import { extractAgent, inspectUnpacked } from './extract.ts';
import { installLimits } from './limits.ts';

const SCRIPT = '#!/bin/sh\necho ready\n';

let base: string;
let folder: string;
let file: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'agent-extract-'));
  folder = join(base, 'unpacked');
  file = join(base, 'download');
});
afterEach(() => rm(base, { recursive: true, force: true }));

async function extract(bytes: Buffer, command = './demo', run: RunCommand = runCommand) {
  await writeFile(file, bytes);
  await extractAgent({
    file,
    folder,
    command,
    limits: installLimits(),
    signal: new AbortController().signal,
    runCommand: run,
  });
}

const modeOf = async (name: string) => (await stat(join(folder, name))).mode & 0o7777;

it('keeps a bare program under the name the registry gives it', async () => {
  await extract(Buffer.from(SCRIPT), './bin/duo');
  expect(await readFile(join(folder, 'bin/duo'), 'utf8')).toBe(SCRIPT);
  expect(await modeOf('bin/duo')).toBe(0o755);
});

it('refuses a download that is neither an archive nor a program', async () => {
  const page = Buffer.from('<!DOCTYPE html><title>Sign in</title>');
  await expect(extract(page)).rejects.toMatchObject({ reason: 'bad_archive' });
});

it('never unpacks an archive the scan refuses', async () => {
  const run = vi.fn<RunCommand>();
  for (const bytes of [gzipTar([{ name: '../demo' }]), zipOf([{ name: '../demo' }])]) {
    await expect(extract(bytes, './demo', run)).rejects.toMatchObject({
      reason: 'unsafe_archive',
    });
    await rm(folder, { recursive: true });
  }
  expect(run).not.toHaveBeenCalled();
});

it.each([
  [{ code: 1, stderr: 'demo: Write failed: No space left on device' }, 'no_space'],
  [{ code: 1, stderr: 'demo: something else' }, 'bad_archive'],
  [{ code: -1, stderr: '', timedOut: true }, 'unexpected'],
])('explains an unpack that failed with %j', async (result, reason) => {
  const run: RunCommand = () => Promise.resolve({ stdout: '', ...result });
  await expect(extract(gzipTar([{ name: 'demo' }]), './demo', run)).rejects.toMatchObject({
    reason,
  });
});

describe.skipIf(process.platform !== 'darwin')('with the Mac’s tar and unzip', () => {
  const tarItems: TarItem[] = [
    { name: './', type: '5' },
    { name: './lib/tool', body: SCRIPT },
    { name: './lib/notes.txt', body: 'notes', mode: 0o600 },
    { name: './demo', type: '2', target: 'lib/tool' },
    { name: './again', type: '1', target: './lib/tool' },
  ];
  const zipItems: ZipItem[] = [
    { name: 'lib/', mode: 0o040755, method: 0 },
    { name: 'lib/tool', body: SCRIPT },
    { name: 'lib/notes.txt', body: 'notes', mode: 0o100600 },
    { name: 'demo', body: 'lib/tool', mode: ZIP_LINK },
  ];

  it.each([
    ['gzip tar', () => gzipTar(tarItems)],
    ['bzip2 tar', () => bzip2Tar(tarItems)],
    ['zip', () => zipOf(zipItems)],
  ])('unpacks a %s', async (_name, bytes) => {
    await extract(bytes());
    expect(await readFile(join(folder, 'demo'), 'utf8')).toBe(SCRIPT);
    expect(await readlink(join(folder, 'demo'))).toBe('lib/tool');
    expect(await modeOf('lib/tool')).toBe(0o755);
    expect(await modeOf('lib/notes.txt')).toBe(0o644);
  });

  it('drops setuid, setgid and world-writable bits', async () => {
    await extract(gzipTar([{ name: 'demo', body: SCRIPT, mode: 0o6777 }]));
    expect(await modeOf('demo')).toBe(0o755);
    await rm(folder, { recursive: true });
    await extract(zipOf([{ name: 'demo', body: SCRIPT, mode: 0o106777 }]));
    expect(await modeOf('demo')).toBe(0o755);
  });

  it('makes the program runnable when the archive forgot to', async () => {
    await extract(gzipTar([{ name: 'demo', body: SCRIPT, mode: 0o644 }]));
    expect(await modeOf('demo')).toBe(0o755);
  });

  it.each([
    ['is missing', { name: 'other', body: SCRIPT }],
    ['is empty', { name: 'demo' }],
    ['is a folder', { name: 'demo/', type: '5' }],
    ['is a broken link', { name: 'demo', type: '2', target: 'gone' }],
  ])('refuses an archive whose program %s', async (_name, item) => {
    await expect(extract(gzipTar([item]))).rejects.toMatchObject({ reason: 'command_missing' });
  });
});

describe('the check after unpacking', () => {
  const listed = (kinds: Record<string, EntryKind>) => ({ kindOf: (name: string) => kinds[name] });
  const inspect = (kinds: Record<string, EntryKind>, maxUnpackedBytes = 1000) =>
    inspectUnpacked(folder, listed(kinds), { maxUnpackedBytes });
  const unsafe = { reason: 'unsafe_archive' };

  beforeEach(async () => {
    await mkdir(join(folder, 'bin'), { recursive: true });
    await writeFile(join(folder, 'bin/demo'), SCRIPT);
  });

  it('accepts what the scan listed', async () => {
    await symlink('bin/demo', join(folder, 'demo'));
    await symlink('later', join(folder, 'dangling'));
    const kinds = { bin: 'folder', 'bin/demo': 'file', demo: 'link', dangling: 'link' } as const;
    await expect(inspect(kinds)).resolves.toBeUndefined();
  });

  it('refuses a file the scan did not list, or listed as something else', async () => {
    await expect(inspect({ bin: 'folder' })).rejects.toMatchObject(unsafe);
    await expect(inspect({ bin: 'folder', 'bin/demo': 'link' })).rejects.toMatchObject(unsafe);
  });

  it('refuses links that leave the folder, directly or through another link', async () => {
    const kinds = { bin: 'folder', 'bin/demo': 'file', out: 'link', loop: 'link' } as const;
    await symlink(base, join(folder, 'out'));
    await expect(inspect(kinds)).rejects.toMatchObject(unsafe);
    await rm(join(folder, 'out'));
    await symlink('../download', join(folder, 'out'));
    await expect(inspect(kinds)).rejects.toMatchObject(unsafe);
    await rm(join(folder, 'out'));
    await symlink('loop', join(folder, 'loop'));
    await expect(inspect(kinds)).rejects.toMatchObject(unsafe);
  });

  it('refuses a hard link to a file outside, and leaves that file alone', async () => {
    const outside = join(base, 'outside');
    await writeFile(outside, 'private');
    await chmod(outside, 0o600);
    await link(outside, join(folder, 'bin/linked'));
    const kinds = { bin: 'folder', 'bin/demo': 'file', 'bin/linked': 'file' } as const;
    await expect(inspect(kinds)).rejects.toMatchObject(unsafe);
    expect((await stat(outside)).mode & 0o777).toBe(0o600);
  });

  it('counts the bytes on disk', async () => {
    const kinds = { bin: 'folder', 'bin/demo': 'file' } as const;
    await expect(inspect(kinds, 5)).rejects.toMatchObject({ reason: 'too_large' });
  });
});
