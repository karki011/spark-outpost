import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  DependencyLockBlocked,
  exists,
  pendingDir,
  stopPreparing,
  takeDependencyLock,
  type DependencyLock,
} from './dependency-lock.ts';
import { lockfileFingerprint } from './deps-install.ts';
import { refreshDependencies } from './deps-refresh.ts';
import type { DepsOptions, DepsPrep, prepareDependencies } from './worktree-deps.ts';

const SWITCH_FILE = 'switch.json';
const LOCK_ATTEMPTS = 3;
const STILL_PREPARING =
  "Spark is still preparing dependencies in this chat's worktree. Try again in a moment.";

const switchSchema = z.object({ before: z.string().min(1), complete: z.boolean() });
export type DependencySwitch = z.infer<typeof switchSchema>;

function switchFile(pending: string): string {
  return path.join(pending, SWITCH_FILE);
}

export async function dependencySwitch(pending: string): Promise<DependencySwitch | null> {
  try {
    return switchSchema.parse(JSON.parse(await readFile(switchFile(pending), 'utf8')));
  } catch {
    return null;
  }
}

export async function switchedDependencies(copy: string): Promise<boolean> {
  const pending = await pendingDir(copy);
  return pending !== null && (await dependencySwitch(pending)) !== null;
}

async function saveSwitch(pending: string, change: DependencySwitch): Promise<void> {
  await mkdir(pending, { recursive: true });
  await writeFile(switchFile(pending), JSON.stringify(change), { mode: 0o600 });
}

async function lockAfterStopping(copy: string, pending: string): Promise<DependencyLock> {
  let refused = new Error(STILL_PREPARING);
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    await stopPreparing(copy);
    try {
      const lock = await takeDependencyLock(pending);
      if (lock) return lock;
    } catch (error) {
      if (!(error instanceof DependencyLockBlocked)) throw error;
      refused = error;
    }
  }
  throw refused;
}

export async function switchFiles(
  copy: string,
  before: string,
  change: () => Promise<void>,
): Promise<void> {
  const pending = await pendingDir(copy);
  if (!pending) return change();
  const lock = await lockAfterStopping(copy, pending);
  try {
    const unfinished = await exists(pending);
    const earlier = await dependencySwitch(pending);
    await saveSwitch(pending, { before, complete: unfinished });
    try {
      await change();
    } catch (error) {
      if (earlier) await saveSwitch(pending, earlier);
      else await rm(unfinished ? switchFile(pending) : pending, { recursive: true, force: true });
      throw error;
    }
    if (!(await exists(path.join(copy, 'package.json')))) {
      await rm(pending, { recursive: true, force: true });
    }
  } finally {
    await lock.release();
  }
}

export async function prepareSwitched(
  prepare: typeof prepareDependencies,
  main: string,
  copy: string,
  { before, complete }: DependencySwitch,
  options: DepsOptions,
): Promise<DepsPrep | null> {
  if (complete && !(await lockfileFingerprint(copy))) return prepare(main, copy, options);
  const { root, signal, onProcess } = options;
  options.onPhase?.('install');
  const state = await refreshDependencies(copy, {
    root,
    before,
    complete,
    ...(signal ? { signal } : {}),
    ...(onProcess ? { onProcess } : {}),
    ...(options.run ? { run: options.run } : {}),
  });
  if (!state?.refresh && !state?.stale) return null;
  return {
    method: state.refresh?.installed ? 'install' : 'skipped',
    durationMs: state.refresh?.durationMs ?? 0,
    note: state.stale,
    folders: 0,
    lockfileMatched: null,
    stale: state.stale !== null,
  };
}
