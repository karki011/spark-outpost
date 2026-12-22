import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UnpackLimits } from './archive-format.ts';
import { bzip2Tar, gzipTar, tarOf, type TarItem } from './crafted-archives.fixture.ts';
import { scanBzip2Tar, scanGzipTar, scanTar } from './tar-scan.ts';

const LIMITS = { maxEntries: 100, maxUnpackedBytes: 1024 * 1024 };

async function* pieces(bytes: Buffer, size: number) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

const scan = (items: readonly TarItem[], limits: UnpackLimits = LIMITS) =>
  scanTar(pieces(tarOf(items), 700), limits);
const scanBytes = (bytes: Buffer) => scanTar(pieces(bytes, 700), LIMITS);

const demo: TarItem = { name: 'bin/demo', body: '#!/bin/sh\n' };

describe('scanning a tar', () => {
  it('lists files, folders and links', async () => {
    const listing = await scan([
      { name: 'bin/', type: '5' },
      demo,
      { name: 'demo', type: '2', target: 'bin/demo' },
      { name: 'copy', type: '1', target: 'bin/demo' },
      { name: 'old-folder/', type: '\0' },
    ]);
    expect(['bin', 'bin/demo', 'demo', 'copy', 'old-folder'].map((n) => listing.kindOf(n))).toEqual(
      ['folder', 'file', 'link', 'file', 'folder'],
    );
  });

  it('reads long names, in either style', async () => {
    const long = `${'folder/'.repeat(30)}demo`;
    const listing = await scan([
      { name: '././@LongLink', type: 'L', body: `${long}\0` },
      { name: 'cut' },
      { name: 'cut', attributes: { path: `other/${long}`, mtime: '1.5' } },
    ]);
    expect(listing.kindOf(long)).toBe('file');
    expect(listing.kindOf(`other/${long}`)).toBe('file');
    expect(listing.kindOf('cut')).toBeUndefined();
  });

  it('uses the real name and size of a sparse file', async () => {
    const sparse = (size: string): TarItem => ({
      name: 'GNUSparseFile.0/demo',
      body: 'x',
      attributes: { 'GNU.sparse.name': 'demo', 'GNU.sparse.realsize': size },
    });
    expect((await scan([sparse('4096')])).kindOf('demo')).toBe('file');
    await expect(scan([sparse('99999999')])).rejects.toMatchObject({ reason: 'too_large' });
  });

  it.each<[string, TarItem[]]>([
    ['an absolute path', [{ name: '/tmp/demo' }]],
    ['a path above the folder', [{ name: '../demo' }]],
    ['a path above the folder in its attributes', [{ name: 'x', attributes: { path: '../x' } }]],
    [
      'a path above the folder in a sparse name',
      [{ name: 'x', attributes: { 'GNU.sparse.name': '../x' } }],
    ],
    ['a link to an absolute path', [{ name: 'x', type: '2', target: '/etc' }]],
    ['a link above the folder', [{ name: 'a/x', type: '2', target: '../../etc' }]],
    [
      'a long link above the folder',
      [{ name: 'x', type: '2', target: 'ok', attributes: { linkpath: '../etc' } }].map(
        ({ target: _target, ...item }) => item,
      ),
    ],
    ['a hard link above the folder', [{ name: 'x', type: '1', target: '../etc/passwd' }]],
    ['a hard link to a file it lacks', [{ name: 'x', type: '1', target: 'etc/passwd' }]],
    ['a write through a link', [{ name: 'x', type: '2', target: 'y' }, { name: 'x/demo' }]],
    ['a link that replaces a folder in use', [demo, { name: 'bin', type: '2', target: 'y' }]],
    ['a character device', [{ name: 'x', type: '3' }]],
    ['a block device', [{ name: 'x', type: '4' }]],
    ['a fifo', [{ name: 'x', type: '6' }]],
    ['an old sparse file', [{ name: 'x', type: 'S' }]],
    ['the same file twice', [demo, demo]],
  ])('refuses %s', async (_name, items) => {
    await expect(scan(items)).rejects.toMatchObject({ reason: 'unsafe_archive' });
  });

  it('refuses too many files and too many bytes', async () => {
    const many = Array.from({ length: 101 }, (_, index) => ({ name: `f${index}` }));
    await expect(scan(many)).rejects.toMatchObject({ reason: 'too_large' });
    const limits = { ...LIMITS, maxUnpackedBytes: 4096 };
    const big = { name: 'big', body: Buffer.alloc(8192) };
    await expect(scan([big], limits)).rejects.toMatchObject({ reason: 'too_large' });
  });

  it('refuses damaged and ambiguous headers', async () => {
    const good = tarOf([demo]);
    const flipped = Buffer.from(good);
    flipped[0] = 0x7a;
    const hidden = Buffer.concat([good, tarOf([{ name: 'hidden' }])]);
    const global = tarOf([{ name: 'g', type: 'g', body: '15 path=../bad\n' }, demo]);
    const folderWithBody = tarOf([{ name: 'x', type: '5', body: 'y' }]);
    const twoNames = tarOf([
      { name: '././@LongLink', type: 'L', body: 'one\0' },
      { name: 'cut', attributes: { path: 'two' } },
    ]);
    const cut = good.subarray(0, 600);
    for (const bytes of [flipped, hidden, global, folderWithBody, twoNames, cut]) {
      await expect(scanBytes(bytes)).rejects.toMatchObject({ reason: 'bad_archive' });
    }
    await expect(scanBytes(Buffer.alloc(1024))).rejects.toMatchObject({ reason: 'bad_archive' });
  });
});

describe('scanning a compressed tar', () => {
  let folder: string;
  let file: string;
  const { signal } = new AbortController();
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'agent-tar-'));
    file = join(folder, 'download');
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('reads gzip', async () => {
    await writeFile(file, gzipTar([demo]));
    expect((await scanGzipTar(file, LIMITS, signal)).kindOf('bin/demo')).toBe('file');
  });

  it('refuses damaged gzip and a small file that unpacks to a huge one', async () => {
    await writeFile(file, gzipTar([demo]).subarray(0, 60));
    await expect(scanGzipTar(file, LIMITS, signal)).rejects.toMatchObject({
      reason: 'bad_archive',
    });
    await writeFile(file, gzipSync(tarOf([{ name: 'bomb', body: Buffer.alloc(20_000_000) }])));
    await expect(scanGzipTar(file, LIMITS, signal)).rejects.toMatchObject({ reason: 'too_large' });
  });

  it('stops when it is cancelled', async () => {
    await writeFile(file, gzipTar([demo]));
    await expect(scanGzipTar(file, LIMITS, AbortSignal.abort())).rejects.toThrow();
  });

  describe.skipIf(process.platform !== 'darwin')('with the Mac’s bzip2', () => {
    it('reads bzip2', async () => {
      await writeFile(file, bzip2Tar([demo]));
      expect((await scanBzip2Tar(file, LIMITS, signal)).kindOf('bin/demo')).toBe('file');
    });

    it('refuses damaged bzip2 and a bomb', async () => {
      const good = bzip2Tar([demo]);
      await writeFile(file, good.subarray(0, good.length - 8));
      await expect(scanBzip2Tar(file, LIMITS, signal)).rejects.toMatchObject({
        reason: 'bad_archive',
      });
      await writeFile(file, bzip2Tar([{ name: 'bomb', body: Buffer.alloc(20_000_000) }]));
      await expect(scanBzip2Tar(file, LIMITS, signal)).rejects.toMatchObject({
        reason: 'too_large',
      });
    });
  });
});
