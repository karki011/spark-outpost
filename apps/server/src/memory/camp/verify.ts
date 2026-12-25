import { createHash } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { CampLesson } from '@spark-outpost/contracts';
import { LOCKFILE_NAMES, packageManager } from '../../checks/detect.ts';
import { isCredentialPath, isIgnoredPath, parseSparkIgnore } from '../../projects/path-policy.ts';

const MAX_BYTES = 256 * 1024;
const MANAGER =
  /^(npm|pnpm|yarn|bun)@(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\+sha(?:224\.[a-f0-9]{56}|256\.[a-f0-9]{64}|384\.[a-f0-9]{96}|512\.[a-f0-9]{128}))?$/u;
const SCRIPTS = ['test', 'lint', 'typecheck', 'build'] as const;

async function optionalStat(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

interface CampRoot {
  path: string;
  folder: string;
  identity: Stats;
  signal: AbortSignal;
}

async function checkRoot(root: CampRoot): Promise<void> {
  for (const path of new Set([root.path, root.folder])) {
    root.signal.throwIfAborted();
    const stat = await lstat(path);
    if (!stat.isDirectory() || stat.dev !== root.identity.dev || stat.ino !== root.identity.ino)
      throw new Error('Camp directory changed');
  }
  root.signal.throwIfAborted();
}

async function boundedText(root: CampRoot, name: string): Promise<string | null> {
  await checkRoot(root);
  const path = join(root.folder, name);
  const before = await optionalStat(path);
  root.signal.throwIfAborted();
  if (!before) return null;
  if (!before.isFile() || before.size > MAX_BYTES) throw new Error('Unsupported camp file');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    root.signal.throwIfAborted();
    const stat = await handle.stat();
    await checkRoot(root);
    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size > MAX_BYTES
    )
      throw new Error('Camp file changed');
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    root.signal.throwIfAborted();
    if (bytesRead !== stat.size) throw new Error('Camp file changed');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

async function consistentLocks(root: CampRoot, manager: string): Promise<boolean> {
  for (const file of [...LOCKFILE_NAMES, 'npm-shrinkwrap.json']) {
    root.signal.throwIfAborted();
    const stat = await optionalStat(join(root.folder, file));
    if (stat && (!stat.isFile() || packageManager(new Set([file])) !== manager)) return false;
  }
  return true;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fingerprint(...facts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
}

async function readCamp(path: string, signal: AbortSignal): Promise<CampLesson[]> {
  try {
    const identity = await lstat(path);
    if (!identity.isDirectory()) return [];
    signal.throwIfAborted();
    const folder = await realpath(path);
    const root = { path, folder, identity, signal };
    if (isCredentialPath(folder)) return [];
    const ignore = parseSparkIgnore((await boundedText(root, '.sparkignore')) ?? '');
    if (isIgnoredPath('package.json', ignore)) return [];
    const raw = await boundedText(root, 'package.json');
    if (!raw) return [];
    const manifest: unknown = JSON.parse(raw);
    if (!record(manifest) || typeof manifest.packageManager !== 'string') return [];
    const declaration = manifest.packageManager;
    const manager = MANAGER.exec(declaration)?.[1];
    if (!manager || !(await consistentLocks(root, manager))) return [];
    await checkRoot(root);
    const lessons: CampLesson[] = [
      {
        kind: 'manager',
        text: `This camp uses ${manager} for dependencies.`,
        evidence: 'package.json → packageManager',
        fingerprint: fingerprint(declaration),
      },
    ];
    const scripts = manifest.scripts;
    if (!record(scripts)) return lessons;
    for (const kind of SCRIPTS) {
      const script = scripts[kind];
      if (typeof script !== 'string' || !script.trim()) continue;
      lessons.push({
        kind,
        text: `This camp defines a ${kind} script for ${manager}.`,
        evidence: `package.json → scripts.${kind}`,
        fingerprint: fingerprint(
          declaration,
          kind,
          scripts[`pre${kind}`],
          script,
          scripts[`post${kind}`],
        ),
      });
    }
    return lessons;
  } catch {
    return [];
  }
}

export class CampReadTimeout extends Error {}

const MAX_OUTSTANDING = 4;

interface CampRead {
  path: string;
  signal: AbortSignal;
  work: Promise<CampLesson[]>;
}

const outstanding = new Set<CampRead>();

function readsInTheWay(path: string): CampRead[] {
  const reads = [...outstanding];
  if (reads.some((read) => read.path === path && read.signal.aborted)) throw new CampReadTimeout();
  if (reads.length < MAX_OUTSTANDING) return [];
  const running = reads.filter((read) => !read.signal.aborted);
  if (running.length === 0) throw new CampReadTimeout();
  return running;
}

export async function verifyCamp(root: string): Promise<CampLesson[]> {
  if (!isAbsolute(root)) return [];
  const path = resolve(root);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new CampReadTimeout());
    }, 500);
  });
  try {
    for (let waiting = readsInTheWay(path); waiting.length > 0; waiting = readsInTheWay(path)) {
      await Promise.race([...waiting.map((read) => read.work), timeout]);
    }
    const read: CampRead = {
      path,
      signal: controller.signal,
      work: readCamp(path, controller.signal).finally(() => {
        outstanding.delete(read);
      }),
    };
    outstanding.add(read);
    return await Promise.race([read.work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
