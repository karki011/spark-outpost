import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { UnpackLimits } from './archive-format.ts';
import { ZIP_LINK, zipOf, type ZipItem } from './crafted-archives.fixture.ts';
import { scanZip } from './zip-scan.ts';

const LIMITS = { maxEntries: 100, maxUnpackedBytes: 1024 * 1024 };
const { signal } = new AbortController();
const demo: ZipItem = { name: 'bin/demo', body: '#!/bin/sh\n' };
const hidden: ZipItem = { name: 'inner', method: 0, body: 'x' };

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'agent-zip-'));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function scanBytes(bytes: Buffer, limits: UnpackLimits = LIMITS) {
  const file = join(folder, 'download');
  await writeFile(file, bytes);
  return scanZip(file, limits, signal);
}
const scan = (items: readonly ZipItem[], limits?: UnpackLimits) => scanBytes(zipOf(items), limits);

it('lists files, folders and links, packed or stored', async () => {
  const listing = await scan([
    { name: 'bin/', mode: 0o040755, method: 0 },
    demo,
    { name: 'stored', body: 'plain', method: 0 },
    { name: 'plain', body: 'no mode', mode: 0 },
    { name: 'demo', body: 'bin/demo', mode: ZIP_LINK },
  ]);
  expect(['bin', 'bin/demo', 'stored', 'plain', 'demo'].map((n) => listing.kindOf(n))).toEqual([
    'folder',
    'file',
    'file',
    'file',
    'link',
  ]);
});

it.each<[string, ZipItem[]]>([
  ['an absolute path', [{ name: '/tmp/demo' }]],
  ['a path above the folder', [{ name: '../demo' }]],
  ['a Windows path', [{ name: '..\\demo' }]],
  ['a name unzip would shorten', [{ name: 'demo;1' }]],
  ['a name with a control letter', [{ name: '.\x01./demo' }]],
  ['a link to an absolute path', [{ name: 'x', body: '/etc', mode: ZIP_LINK }]],
  ['a link above the folder', [{ name: 'a/x', body: '../../etc', mode: ZIP_LINK }]],
  ['a write through a link', [{ name: 'x', body: 'y', mode: ZIP_LINK }, { name: 'x/demo' }]],
  ['a device', [{ name: 'x', mode: 0o020644 }]],
  ['a fifo', [{ name: 'x', mode: 0o010644 }]],
  ['the same file twice', [demo, demo]],
])('refuses %s', async (_name, items) => {
  await expect(scan(items)).rejects.toMatchObject({ reason: 'unsafe_archive' });
});

it.each<[string, ZipItem[]]>([
  ['two different names for one file', [{ ...demo, localName: '../demo1' }]],
  ['an encrypted file', [{ ...demo, flags: 1 }]],
  ['an unknown method', [{ ...demo, method: 12 }]],
  ['a file larger than it says', [{ ...demo, claimedSize: 2 }]],
  ['a file smaller than it says', [{ ...demo, claimedSize: 200 }]],
  [
    'a file hidden inside another',
    [
      { name: 'outer', method: 0, body: zipOf([hidden]) },
      { ...hidden, offset: 30 + 'outer'.length },
    ],
  ],
  [
    'a second name in the extra field',
    [
      {
        ...demo,
        extra: Buffer.concat([Buffer.from('757008000100000000', 'hex'), Buffer.from('../')]),
      },
    ],
  ],
  ['no files', []],
])('refuses %s', async (_name, items) => {
  await expect(scan(items)).rejects.toMatchObject({ reason: 'bad_archive' });
});

it('refuses a cut file and anything after its end', async () => {
  const good = zipOf([demo]);
  for (const bytes of [
    good.subarray(0, 40),
    good.subarray(0, good.length - 4),
    Buffer.concat([good, Buffer.from('more')]),
    Buffer.concat([Buffer.from('before'), good]),
  ]) {
    await expect(scanBytes(bytes)).rejects.toMatchObject({ reason: 'bad_archive' });
  }
});

it('refuses too many files and too many bytes', async () => {
  const many = Array.from({ length: 101 }, (_, index) => ({ name: `f${index}` }));
  await expect(scan(many)).rejects.toMatchObject({ reason: 'too_large' });
  const bomb = { name: 'bomb', body: Buffer.alloc(5_000_000) };
  await expect(scan([bomb])).rejects.toMatchObject({ reason: 'too_large' });
  await expect(scan([{ ...bomb, claimedSize: 10 }])).rejects.toMatchObject({
    reason: 'bad_archive',
  });
});
