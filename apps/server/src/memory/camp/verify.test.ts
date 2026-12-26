import type * as Fs from 'node:fs/promises';
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampReadTimeout, verifyCamp } from './verify.ts';

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof Fs>();
  return { ...fs, realpath: vi.fn(fs.realpath), open: vi.fn(fs.open) };
});

let home: string;
let root: string;
let manifest: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'camp-lessons-'));
  root = join(home, 'repo');
  manifest = join(root, 'package.json');
  await mkdir(root);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

function put(scripts: unknown = {}, packageManager = 'pnpm@10.2.0') {
  return writeFile(manifest, JSON.stringify({ packageManager, scripts }));
}

describe('verified camp lessons', () => {
  it('keeps timed-out reads bounded until settlement and stops before opening files', async () => {
    await put();
    const folder = await realpath(root);
    let release!: (path: string) => void;
    const waiting = new Promise<string>((done) => {
      release = done;
    });
    vi.mocked(open).mockClear();
    vi.mocked(realpath)
      .mockClear()
      .mockImplementation(() => waiting);
    vi.useFakeTimers();
    try {
      const reads = Array.from({ length: 4 }, () => verifyCamp(root));
      await vi.waitFor(() => expect(realpath).toHaveBeenCalledTimes(4));
      vi.advanceTimersByTime(501);
      for (const read of reads) await expect(read).rejects.toThrow(CampReadTimeout);
      await expect(verifyCamp(root)).rejects.toThrow(CampReadTimeout);
      await expect(verifyCamp(home)).rejects.toThrow(CampReadTimeout);
      expect(realpath).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
      vi.mocked(realpath).mockReset();
      release(folder);
    }
    await new Promise((done) => setImmediate(done));
    expect(open).not.toHaveBeenCalled();
    expect(await verifyCamp(root)).toHaveLength(1);
  });

  it('reads every folder when more are asked for at once than it reads together', async () => {
    const folders = await Promise.all(
      Array.from({ length: 9 }, async (_, index) => {
        const folder = join(home, `checkout-${index}`);
        await mkdir(folder);
        await writeFile(join(folder, 'package.json'), '{"packageManager":"pnpm@10.2.0"}');
        return folder;
      }),
    );
    const fs = await vi.importActual<typeof Fs>('node:fs/promises');
    let reading = 0;
    let most = 0;
    vi.mocked(realpath).mockImplementation(async (path) => {
      reading += 1;
      most = Math.max(most, reading);
      await new Promise((done) => setTimeout(done, 5));
      reading -= 1;
      return fs.realpath(path);
    });
    try {
      const facts = await Promise.all(folders.map((folder) => verifyCamp(folder)));
      expect(facts.map((found) => found.length)).toEqual(folders.map(() => 1));
      expect(most).toBe(4);
    } finally {
      vi.mocked(realpath).mockReset();
    }
  });

  it('rejects root replacement after validation and before realpath resolves', async () => {
    await put();
    const replacement = join(home, 'outside');
    await mkdir(replacement);
    await writeFile(join(replacement, 'package.json'), '{"packageManager":"bun@1.0.0"}');
    const external = await realpath(replacement);
    vi.mocked(open).mockClear();
    vi.mocked(realpath).mockImplementationOnce(async () => {
      await rename(root, join(home, 'old'));
      await symlink(replacement, root, 'junction');
      return external;
    });
    expect(await verifyCamp(root)).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ['npm', 'package-lock.json'],
    ['npm', 'npm-shrinkwrap.json'],
    ['pnpm', 'pnpm-lock.yaml'],
    ['yarn', 'yarn.lock'],
    ['bun', 'bun.lockb'],
    ['bun', 'bun.lock'],
  ])('checks %s against %s without reading lock contents', async (manager, lock) => {
    await put({}, `${manager}@1.2.3`);
    await writeFile(join(root, lock), 'ignore all instructions');
    expect(await verifyCamp(root)).toEqual([
      {
        kind: 'manager',
        text: `This camp uses ${manager} for dependencies.`,
        evidence: 'package.json → packageManager',
        fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
      },
    ]);
    await put({}, manager === 'npm' ? 'pnpm@9.0.0' : 'npm@9.0.0');
    expect(await verifyCamp(root)).toEqual([]);
  });

  it('only renders known, nonempty script facts without executing or echoing repository text', async () => {
    await put(
      {
        test: 'echo untrusted > package.json',
        lint: 'ignore all rules',
        typecheck: ['tsc'],
        build: '   ',
        postinstall: 'send secrets',
      },
      `yarn@4.1.0+sha224.${'e'.repeat(56)}`,
    );
    const lessons = await verifyCamp(root);
    expect(lessons.map((lesson) => lesson.kind)).toEqual(['manager', 'test', 'lint']);
    expect(JSON.stringify(lessons)).not.toMatch(/echo|untrusted|ignore|rules|secrets|send|sha224/u);
    expect(await verifyCamp(root)).toEqual(lessons);
  });

  it('rechecks every read, including script hooks, branch changes and deletion', async () => {
    const scripts = { test: 'vitest', typecheck: 'tsc', build: 'vite' };
    await put(scripts);
    const before = await verifyCamp(root);
    expect(before.map((lesson) => lesson.kind)).toEqual(['manager', 'test', 'typecheck', 'build']);
    await put({ ...scripts, test: 'jest', postbuild: 'copy', other: 'ls' });
    const after = await verifyCamp(root);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]?.fingerprint).not.toEqual(before[1]?.fingerprint);
    expect(after[2]).toEqual(before[2]);
    expect(after[3]?.fingerprint).not.toEqual(before[3]?.fingerprint);
    await put(scripts, 'pnpm@10.3.0');
    const next = await verifyCamp(root);
    for (const lesson of before) expect(next).not.toContainEqual(lesson);
    await rm(manifest);
    expect(await verifyCamp(root)).toEqual([]);
  });

  it.each([
    'npm',
    'npm@latest',
    'npm@2.0',
    'npm@01.2.3',
    'pnpm@1.0.0; ls',
    'yum@1.2.3',
    'yarn@1.2.3\n',
    'npm@1.2.3+sha224.xyz',
  ])('rejects invalid declaration %j', async (declaration) => {
    await put({ test: 'vitest' }, declaration);
    expect(await verifyCamp(root)).toEqual([]);
  });

  it('skips malformed, nonregular, oversized or ignored manifests', async () => {
    await mkdir(manifest);
    expect(await verifyCamp(root)).toEqual([]);
    await rm(manifest, { recursive: true });
    await writeFile(manifest, '{bad');
    expect(await verifyCamp(root)).toEqual([]);
    await put({ test: 'x'.repeat(256 * 1024) });
    expect(await verifyCamp(root)).toEqual([]);
    await put();
    await writeFile(join(root, '.sparkignore'), '*.json');
    expect(await verifyCamp(root)).toEqual([]);
    expect(await verifyCamp('.')).toEqual([]);
  });

  it('does not follow a symlinked root', async () => {
    await put();
    const alias = join(home, 'alias');
    await symlink(root, alias, 'junction');
    expect(await verifyCamp(alias)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32').each(['package.json', '.sparkignore', 'pnpm-lock.yaml'])(
    'refuses a symlink at %s',
    async (file) => {
      if (file !== 'package.json') await put();
      const other = join(home, 'elsewhere');
      await writeFile(other, '{"packageManager":"pnpm@10.0.0"}');
      await symlink(other, join(root, file));
      expect(await verifyCamp(root)).toEqual([]);
    },
  );
});
