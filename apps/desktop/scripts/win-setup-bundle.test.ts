import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SETUP_MAGIC,
  setupArtifactName,
  setupMetaText,
  wrapWinSetup,
  wrapWinSetups,
} from './win-setup-bundle.ts';

const dirs: string[] = [];

async function scratch(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'spark-setup-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const meta = {
  version: '0.1.1',
  productName: 'Spark Outpost',
  appExe: 'Spark Outpost.exe',
  installDir: 'spark-outpost',
  unpackedBytes: 4096,
};

describe('the Windows setup file', () => {
  it('names the setup file beside the installer, outside the installer pattern', () => {
    expect(setupArtifactName('/r/Spark-Outpost-0.1.1-windows-alpha-x64.exe')).toBe(
      '/r/Spark-Outpost-0.1.1-windows-alpha-x64-setup.exe',
    );
    expect(() => setupArtifactName('/r/Spark-Outpost-0.1.1-arm64.dmg')).toThrow();
  });

  it('puts the setup program, then the installer, its details and a trailer', async () => {
    const dir = await scratch();
    const stub = path.join(dir, 'spark-setup.exe');
    const installer = path.join(dir, 'Spark-Outpost-0.1.1-windows-alpha-x64.exe');
    await writeFile(stub, 'MZ-setup-program');
    await writeFile(installer, 'nsis-installer');
    const out = await wrapWinSetup({ stub, installer, meta });
    const bytes = await readFile(out);
    const trailer = bytes.subarray(bytes.length - 24);
    const installerLength = Number(trailer.readBigInt64LE(0));
    const metaLength = Number(trailer.readBigInt64LE(8));
    expect(trailer.subarray(16).toString('ascii')).toBe(SETUP_MAGIC);
    const metaStart = bytes.length - 24 - metaLength;
    expect(bytes.subarray(metaStart, bytes.length - 24).toString('utf8')).toBe(setupMetaText(meta));
    expect(bytes.subarray(metaStart - installerLength, metaStart).toString()).toBe(
      'nsis-installer',
    );
    expect(bytes.subarray(0, metaStart - installerLength).toString()).toBe('MZ-setup-program');
  });

  it('leaves the plain installer alone when the setup program was not built', async () => {
    const dir = await scratch();
    const wrapped = await wrapWinSetups({
      repoRoot: dir,
      artifacts: [path.join(dir, 'Spark-Outpost-0.1.1-windows-alpha-x64.exe')],
      unpackedDir: dir,
      version: '0.1.1',
      productName: 'Spark Outpost',
      installDir: 'spark-outpost',
    });
    expect(wrapped).toEqual([]);
  });

  it('records the unpacked size so the progress bar has a total', async () => {
    const dir = await scratch();
    const stub = path.join(dir, '.local/win-setup/x64/spark-setup.exe');
    const unpacked = path.join(dir, 'win-unpacked');
    const installer = path.join(dir, 'Spark-Outpost-0.1.1-windows-alpha-x64.exe');
    await writeFile(installer, 'nsis');
    await mkdir(path.dirname(stub), { recursive: true });
    await mkdir(path.join(unpacked, 'resources'), { recursive: true });
    await writeFile(stub, 'MZ');
    await writeFile(path.join(unpacked, 'Spark Outpost.exe'), 'x'.repeat(100));
    await writeFile(path.join(unpacked, 'resources', 'app.bin'), 'y'.repeat(50));
    const [out] = await wrapWinSetups({
      repoRoot: dir,
      artifacts: [installer, path.join(dir, 'latest.yml')],
      unpackedDir: unpacked,
      version: '0.1.1',
      productName: 'Spark Outpost',
      installDir: 'spark-outpost',
    });
    expect((await readFile(out!)).toString()).toContain('unpackedBytes=150\n');
  });
});
