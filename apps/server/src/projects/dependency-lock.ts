import { randomUUID } from 'node:crypto';
import {
  access,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { z } from 'zod';
import { endRecordedProcess, stillRuns, thisProcess } from '../terminal/process-identity.ts';

const PENDING_DIR = 'spark-deps';
const LOCK_DIR = 'spark-deps.lock';
const PROCESS_FILE = 'process.json';
const OWNER_PREFIX = 'owner-';
const STOP_PREFIX = 'stop-';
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

export class DependencyLockBlocked extends Error {
  constructor(folder: string) {
    super(
      `Spark could not take its lock in ${folder}. Another program may be using that folder, or Spark may not be allowed to write there.`,
    );
  }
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

const ownerFile = (token: string): string => `${OWNER_PREFIX}${token}`;
const stopFile = (token: string): string => `${STOP_PREFIX}${token}`;

async function filesIn(lock: string): Promise<string[]> {
  return readdir(lock).catch(() => []);
}

async function ownerFileIn(lock: string): Promise<string | null> {
  return (await filesIn(lock)).find((name) => name.startsWith(OWNER_PREFIX)) ?? null;
}

function missingFile(error: NodeJS.ErrnoException): null {
  if (error.code === 'ENOENT') return null;
  throw error;
}

async function ownerFrom(lock: string, file: string): Promise<Owner | null> {
  const text = await readFile(path.join(lock, file), 'utf8').catch(missingFile);
  if (text === null) return null;
  try {
    return ownerSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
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

async function letGo(lock: string, ownedBy: string | null): Promise<void> {
  if (ownedBy) await rm(path.join(lock, ownedBy), { force: true });
  const left = await filesIn(lock);
  if (left.some((name) => name.startsWith(OWNER_PREFIX))) return;
  await Promise.all(left.map((name) => rm(path.join(lock, name), { force: true })));
  await rmdir(lock).catch(() => undefined);
}

async function clearDeadLock(lock: string): Promise<boolean> {
  const file = await ownerFileIn(lock);
  const owner = file ? await ownerFrom(lock, file) : null;
  if (owner && (await stillRuns(owner))) return false;
  await letGo(lock, file);
  return true;
}

export async function takeDependencyLock(pending: string): Promise<DependencyLock | null> {
  const lock = lockOf(pending);
  const token = randomUUID();
  const staged = `${lock}.${token}`;
  await mkdir(staged, { recursive: true });
  await writeFile(
    path.join(staged, ownerFile(token)),
    JSON.stringify({ ...(await thisProcess()), token }),
    { mode: 0o600 },
  );
  try {
    for (let attempt = 0; attempt < TAKE_ATTEMPTS; attempt += 1) {
      if (await placed(staged, lock)) {
        return {
          stopAsked: () => exists(path.join(lock, stopFile(token))),
          release: () => letGo(lock, ownerFile(token)),
        };
      }
      if (!(await clearDeadLock(lock))) return null;
    }
    throw new DependencyLockBlocked(path.dirname(lock));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export async function dependencyLockHeld(pending: string): Promise<boolean> {
  return (await ownerFileIn(lockOf(pending))) !== null;
}

export async function stopPreparing(copy: string, limitMs = STOP_LIMIT_MS): Promise<void> {
  const pending = await pendingDir(copy);
  if (!pending) return;
  const lock = lockOf(pending);
  const file = await ownerFileIn(lock);
  const owner = file ? await ownerFrom(lock, file) : null;
  if (file && owner) {
    await writeFile(path.join(lock, stopFile(owner.token)), '').catch(() => undefined);
    const until = Date.now() + limitMs;
    while (
      Date.now() < until &&
      (await exists(path.join(lock, file))) &&
      (await stillRuns(owner))
    ) {
      await pause(STOP_POLL_MS);
    }
  }
  await endRecordedProcess(processFile(pending));
}
