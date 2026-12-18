import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installSlackcli, slackcliFileIn } from './install.ts';
import { slackcliAsset, slackcliAssetUrl } from './release.ts';

const BODY = Buffer.from('#!/bin/sh\necho stand-in\n');
const ASSET = {
  name: 'slackcli-macos-arm64',
  sha256: createHash('sha256').update(BODY).digest('hex'),
  bytes: BODY.length,
};

let binDir: string;
let asked: string[];

function serving(body: Buffer, status = 200): typeof fetch {
  return async (url) => {
    asked.push(String(url));
    return new Response(new Uint8Array(body), { status });
  };
}

beforeEach(async () => {
  binDir = await mkdtemp(join(tmpdir(), 'spark-slackcli-'));
  asked = [];
});

afterEach(async () => {
  await rm(binDir, { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('installing slackcli', () => {
  it('downloads the pinned release into the folder and makes it runnable', async () => {
    const file = await installSlackcli({
      binDir,
      mayReplace: null,
      asset: ASSET,
      fetch: serving(BODY),
    });
    expect(file).toBe(slackcliFileIn(binDir));
    expect(asked).toEqual([
      'https://github.com/shaharia-lab/slackcli/releases/download/v0.21.0/slackcli-macos-arm64',
    ]);
    expect(await readFile(file)).toEqual(BODY);
    expect((await stat(file)).mode & 0o111).not.toBe(0);
  });

  it.each([
    [
      'a changed file of the same size',
      Buffer.from(BODY.toString().replace('stand-in', 'tampered')),
    ],
    ['a shorter file', BODY.subarray(0, 5)],
    ['a longer file', Buffer.concat([BODY, BODY])],
  ])('refuses %s and leaves nothing behind', async (_, body) => {
    await expect(
      installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: serving(body) }),
    ).rejects.toThrow(/checksum|too large/);
    expect(await readdir(binDir)).toEqual([]);
  });

  it('keeps the working copy when an update download is refused', async () => {
    await installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: serving(BODY) });
    await expect(
      installSlackcli({
        binDir,
        mayReplace: async () => true,
        asset: ASSET,
        fetch: serving(Buffer.from('bad')),
      }),
    ).rejects.toThrow();
    expect(await readFile(slackcliFileIn(binDir))).toEqual(BODY);
  });

  it('leaves the file alone when it stopped being Spark’s during an update download', async () => {
    await installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: serving(BODY) });
    await writeFile(slackcliFileIn(binDir), 'the user’s own build');
    await expect(
      installSlackcli({
        binDir,
        mayReplace: async () => false,
        asset: ASSET,
        fetch: serving(BODY),
      }),
    ).rejects.toThrow('changed during the download');
    expect(await readFile(slackcliFileIn(binDir), 'utf8')).toBe('the user’s own build');
    expect(await readdir(binDir)).toEqual(['slackcli']);
  });

  it('refuses to replace a file it did not install, runnable or not', async () => {
    await writeFile(slackcliFileIn(binDir), 'notes, not a program');
    await expect(
      installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: serving(BODY) }),
    ).rejects.toThrow('will not replace');
    expect(asked).toEqual([]);
    expect(await readFile(slackcliFileIn(binDir), 'utf8')).toBe('notes, not a program');
  });

  it('reports a failed download and a dropped connection in plain words', async () => {
    await expect(
      installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: serving(BODY, 404) }),
    ).rejects.toThrow('HTTP 404');
    const offline: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(
      installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: offline }),
    ).rejects.toThrow('Check your connection');
  });
});

describe('the pinned release', () => {
  it('has a download for each Mac and none for an unknown computer', () => {
    expect(slackcliAsset('darwin', 'arm64')?.name).toBe('slackcli-macos-arm64');
    expect(slackcliAsset('darwin', 'x64')?.name).toBe('slackcli-macos');
    expect(slackcliAsset('freebsd', 'x64')).toBeNull();
    expect(slackcliAssetUrl(slackcliAsset('darwin', 'x64')!)).toMatch(/^https:\/\/github\.com\//);
  });

  it('leaves a file that appears during a first install and removes its own download', async () => {
    const target = slackcliFileIn(binDir);
    const appearing: typeof fetch = async (url) => {
      await writeFile(target, 'the user’s own build');
      return serving(BODY)(url);
    };
    await expect(
      installSlackcli({ binDir, mayReplace: null, asset: ASSET, fetch: appearing }),
    ).rejects.toThrow('appeared');
    expect(await readFile(target, 'utf8')).toBe('the user’s own build');
    expect(await readdir(binDir)).toEqual(['slackcli']);
  });

  it('hands over the checked download before it is put in place', async () => {
    const seen: string[] = [];
    await installSlackcli({
      binDir,
      mayReplace: null,
      asset: ASSET,
      fetch: serving(BODY),
      beforePublish: async (staged, target) => {
        seen.push(await readFile(staged, 'utf8'), target, String((await readdir(binDir)).length));
      },
    });
    expect(seen).toEqual([BODY.toString(), slackcliFileIn(binDir), '1']);
  });
});
