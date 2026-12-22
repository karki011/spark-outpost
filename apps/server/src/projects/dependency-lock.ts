import { randomUUID } from 'node:crypto';
import { access, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { z } from 'zod';
import { endRecordedProcess, stillRuns, thisProcess } from '../terminal/process-identity.ts';

const PENDING_DIR = 'spark-deps';
const LOCK_DIR = 'spark-deps.lock';
const PROCESS_FILE = 'process.json';
const OWNER_FILE = 'owner.json';
const STOP_FILE = 'stop';
const TAKE_ATTEMPTS = 3;
const STOP_LIMIT_MS = 5_000;
const STOP_POLL_MS = 50;
const HELD_CODES = new Set(['ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES']);

const ownerSchema = z.object({
  pid: z.number().int().positive(),
  started: z.string(),
  token: z.string().min(1),
});
type Owner = z.infer<typeof ownerSchema>;

export interface DependencyLock {
  stopAsked(): Promise<boolean>;
  release(): Promise<void>;
}

export async function exists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}

async function gitDirOf(folder: string): Promise<string | null> {
  if (!(await exists(folder))) return null;
  let at = path.resolve(folder);
  for (;;) {
    const link = path.join(at, '.git');
    const found = await lstat(link).catch(() => null);
    if (found?.isDirectory()) return link;
    if (found?.isFile()) {
      const target = /^gitdir: (.+)$/m.exec(await readFile(link, 'utf8'))?.[1]?.trim();
      return target ? path.resolve(at, target) : null;
    }
    const parent = path.dirname(at);
    if (parent === at) return null;
    at = parent;
  }
}

export async function pendingDir(copy: string): Promise<string | null> {
  const gitDir = await gitDirOf(copy);
  return gitDir ? path.join(gitDir, PENDING_DIR) : null;
}

export function processFile(pending: string): string {
  return path.join(pending, PROCESS_FILE);
}

function lockOf(pending: string): string {
  return path.join(path.dirname(pending), LOCK_DIR);
}

async function ownerOf(lock: string): Promise<Owner | null> {
  try {
    return ownerSchema.parse(JSON.parse(await readFile(path.join(lock, OWNER_FILE), 'utf8')));
  } catch {
    return null;
  }
}

async function heldBy(lock: string, token: string): Promise<boolean> {
  return (await ownerOf(lock))?.token === token;
}

async function placed(staged: string, lock: string): Promise<boolean> {
  try {
    await rename(staged, lock);
    return true;
  } catch (error) {
    if (HELD_CODES.has((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}

async function removeLock(lock: string, token: string | null): Promise<void> {
  const aside = `${lock}.${randomUUID()}`;
  if (
    !(await rename(lock, aside).then(
      () => true,
      () => false,
    ))
  )
    return;
  const taken = await ownerOf(aside);
  if (taken && taken.token !== token) {
    await rename(aside, lock).catch(() => undefined);
    return;
  }
  await rm(aside, { recursive: true, force: true });
}

async function clearDeadLock(lock: string): Promise<boolean> {
  const owner = await ownerOf(lock);
  if (owner && (await stillRuns(owner))) return false;
  await removeLock(lock, owner?.token ?? null);
  return true;
}

export async function takeDependencyLock(pending: string): Promise<DependencyLock | null> {
  const lock = lockOf(pending);
  const token = randomUUID();
  const staged = `${lock}.${token}`;
  await mkdir(staged, { recursive: true });
  await writeFile(
    path.join(staged, OWNER_FILE),
    JSON.stringify({ ...(await thisProcess()), token }),
    { mode: 0o600 },
  );
  for (let attempt = 0; attempt < TAKE_ATTEMPTS; attempt += 1) {
    if (await placed(staged, lock)) {
      return {
        stopAsked: () => exists(path.join(lock, STOP_FILE)),
        release: () => removeLock(lock, token),
      };
    }
    if (!(await clearDeadLock(lock))) break;
  }
  await rm(staged, { recursive: true, force: true });
  return null;
}

export async function dependencyLockHeld(pending: string): Promise<boolean> {
  return exists(lockOf(pending));
}

export async function stopPreparing(copy: string, limitMs = STOP_LIMIT_MS): Promise<void> {
  const pending = await pendingDir(copy);
  if (!pending) return;
  const lock = lockOf(pending);
  const owner = await ownerOf(lock);
  if (owner) {
    await writeFile(path.join(lock, STOP_FILE), '').catch(() => undefined);
    const until = Date.now() + limitMs;
    while (Date.now() < until && (await heldBy(lock, owner.token)) && (await stillRuns(owner))) {
      await pause(STOP_POLL_MS);
    }
  }
  await endRecordedProcess(processFile(pending));
}
