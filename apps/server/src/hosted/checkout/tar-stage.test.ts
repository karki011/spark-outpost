import { lstat, mkdtemp, readFile, readlink, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StageRefusedError } from './tar-blocks.ts';
import { extractTar, stagePath } from './tar-stage.ts';

type Entry = { name: string; type?: string; body?: string; link?: string; mode?: number };

function header(entry: Entry, size: number): Buffer {
  const block = Buffer.alloc(512);
  block.write(entry.name, 0, 100, 'utf8');
  block.write(`${(entry.mode ?? 0o644).toString(8).padStart(7, '0')}\0`, 100, 'latin1');
  block.write('0000000\0', 108, 'latin1');
  block.write('0000000\0', 116, 'latin1');
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
  block.write('00000000000\0', 136, 'latin1');
  block.write(entry.type ?? '0', 156, 'latin1');
  block.write(entry.link ?? '', 157, 100, 'utf8');
  block.write('ustar\u000000', 257, 'latin1');
  block.fill(32, 148, 156);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return block;
}

function archive(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? '');
    parts.push(header(entry, body.length), body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

async function* chunks(data: Buffer, size = 700): AsyncGenerator<Buffer> {
  for (let offset = 0; offset < data.length; offset += size)
    yield data.subarray(offset, offset + size);
}

const LIMITS = { fileBytes: 1024, totalBytes: 4096, entries: 100 };
let stage: string;

beforeEach(async () => {
  stage = await mkdtemp(join(tmpdir(), 'spark-stage-'));
});

afterEach(async () => {
  await rm(stage, { recursive: true, force: true });
});

describe('hosted checkout archive', () => {
  it('keeps files and links as they are and never writes through a link', async () => {
    const report = await extractTar(
      chunks(
        archive([
          { name: './a.txt', body: 'alpha' },
          { name: './run.sh', body: '#!/bin/sh', mode: 0o755 },
          { name: './out', type: '2', link: '/' },
          { name: './out/etc/evil', body: 'should not land' },
          { name: './secret', type: '2', link: '/secrets/secrets.bin' },
          { name: './dup', type: '1', link: './a.txt' },
        ]),
      ),
      stage,
      LIMITS,
    );
    expect((await readdir(stage)).sort()).toEqual(['a.txt', 'dup', 'out', 'run.sh', 'secret']);
    expect((await lstat(join(stage, 'out'))).isSymbolicLink()).toBe(true);
    expect(await readlink(join(stage, 'secret'))).toBe('/secrets/secrets.bin');
    expect(await readFile(join(stage, 'dup'), 'utf8')).toBe('alpha');
    expect((await lstat(join(stage, 'run.sh'))).mode & 0o111).not.toBe(0);
    expect(report.skipped).toEqual([{ path: 'out/etc/evil', reason: 'inside a link' }]);
  });

  it('never lets a folder entry turn a link or a file into a folder', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'spark-outside-'));
    try {
      await extractTar(
        chunks(
          archive([
            { name: './out', type: '2', link: outside },
            { name: './out', type: '5' },
            { name: './out/planted', body: 'through the link' },
            { name: './plain', body: 'a file' },
            { name: './plain', type: '5' },
            { name: './plain/inside', body: 'under a file' },
          ]),
        ),
        stage,
        LIMITS,
      );
      expect(await readdir(outside)).toEqual([]);
      expect((await lstat(join(stage, 'out'))).isSymbolicLink()).toBe(true);
      expect((await lstat(join(stage, 'plain'))).isFile()).toBe(true);
      expect((await readdir(stage)).sort()).toEqual(['out', 'plain']);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('drops git folders, escaping paths and special files', async () => {
    const report = await extractTar(
      chunks(
        archive([
          { name: './.git/config', body: '[core]\n\tfsmonitor = touch /tmp/pwned' },
          { name: './sub/.GIT/hooks/post-index-change', body: 'touch /tmp/pwned' },
          { name: './git~1/config', body: 'x' },
          { name: '../escape', body: 'x' },
          { name: '/etc/passwd', body: 'x' },
          { name: 'a/../../b', body: 'x' },
          { name: './fifo', type: '6' },
          { name: './node_modules/x/index.js', body: 'x' },
          { name: './--upload-pack=touch pwned', body: 'option-like' },
          { name: './line\nbreak.txt', body: 'newline' },
        ]),
      ),
      stage,
      LIMITS,
    );
    expect((await readdir(stage)).sort()).toEqual(['--upload-pack=touch pwned', 'line\nbreak.txt']);
    expect(report.skipped.map((skip) => skip.reason)).toEqual([
      'git folder',
      'git folder',
      'git folder',
      'outside the checkout',
      'outside the checkout',
      'outside the checkout',
      'special file',
    ]);
  });

  it('refuses a file over the size limit and an archive that ends early', async () => {
    const big = archive([{ name: './big.bin', body: 'x'.repeat(2048) }]);
    await expect(extractTar(chunks(big), stage, LIMITS)).rejects.toThrow('big.bin is too large');
    const cut = archive([{ name: './a.txt', body: 'x'.repeat(600) }]).subarray(0, 700);
    await expect(extractTar(chunks(cut), stage, LIMITS)).rejects.toBeInstanceOf(StageRefusedError);
  });

  it('counts a hard link’s copy against the size limit', async () => {
    const linked = archive([
      { name: './a.txt', body: 'four' },
      { name: './b.txt', type: '1', link: './a.txt' },
    ]);
    await expect(
      extractTar(chunks(linked), stage, { fileBytes: 1024, totalBytes: 5, entries: 100 }),
    ).rejects.toBeInstanceOf(StageRefusedError);
  });

  it('refuses a header whose checksum is wrong', async () => {
    const data = archive([{ name: './a.txt', body: 'x' }]);
    data[0] = 'b'.charCodeAt(0);
    await expect(extractTar(chunks(data), stage, LIMITS)).rejects.toThrow('malformed');
  });

  it('places only plain relative paths', () => {
    expect(stagePath('./src/app.ts')).toEqual({ path: 'src/app.ts' });
    expect(stagePath('./dir/')).toEqual({ path: 'dir' });
    expect(stagePath('./')).toEqual({ skip: null });
    expect(stagePath('src//x')).toEqual({ skip: 'outside the checkout' });
    expect(stagePath('src/.Git/x')).toEqual({ skip: 'git folder' });
  });
});
