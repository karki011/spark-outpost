import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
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

async function boundedText(path: string): Promise<string | null> {
  const before = await optionalStat(path);
  if (!before) return null;
  if (!before.isFile() || before.size > MAX_BYTES) throw new Error('Unsupported camp file');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size > MAX_BYTES
    )
      throw new Error('Camp file changed');
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== stat.size) throw new Error('Camp file changed');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

async function consistentLocks(root: string, manager: string): Promise<boolean> {
  const matches = await Promise.all(
    [...LOCKFILE_NAMES, 'npm-shrinkwrap.json'].map(async (file) => {
      const stat = await optionalStat(join(root, file));
      return !stat || (stat.isFile() && packageManager(new Set([file])) === manager);
    }),
  );
  return matches.every(Boolean);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fingerprint(...facts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
}

async function readCamp(root: string): Promise<CampLesson[]> {
  try {
    if (!isAbsolute(root) || !(await lstat(resolve(root))).isDirectory()) return [];
    const folder = await realpath(root);
    if (isCredentialPath(folder)) return [];
    const ignore = parseSparkIgnore((await boundedText(join(folder, '.sparkignore'))) ?? '');
    if (isIgnoredPath('package.json', ignore)) return [];
    const raw = await boundedText(join(folder, 'package.json'));
    if (!raw) return [];
    const manifest: unknown = JSON.parse(raw);
    if (!record(manifest) || typeof manifest.packageManager !== 'string') return [];
    const declaration = manifest.packageManager;
    const manager = MANAGER.exec(declaration)?.[1];
    if (!manager || !(await consistentLocks(folder, manager))) return [];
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

export async function verifyCamp(root: string): Promise<CampLesson[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CampReadTimeout()), 500);
  });
  try {
    return await Promise.race([readCamp(root), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
