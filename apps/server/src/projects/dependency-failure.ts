import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { pendingDir } from './dependency-lock.ts';
import type { DepsPrep } from './worktree-deps.ts';

const FAILURE_FILE = 'spark-deps-failed.json';

const failureSchema: z.ZodType<DepsPrep> = z.object({
  method: z.enum(['clone', 'copy', 'offline_install', 'install', 'skipped']),
  durationMs: z.number(),
  note: z.string().nullable(),
  folders: z.number(),
  lockfileMatched: z.boolean().nullable(),
  stale: z.boolean(),
});

function failureFile(pending: string): string {
  return path.join(path.dirname(pending), FAILURE_FILE);
}

export async function saveDependencyFailure(pending: string, prep: DepsPrep): Promise<void> {
  await writeFile(failureFile(pending), JSON.stringify(prep), { mode: 0o600 });
}

export async function clearDependencyFailure(pending: string): Promise<void> {
  await rm(failureFile(pending), { force: true });
}

export async function dependencyFailure(pending: string): Promise<DepsPrep | null> {
  try {
    return failureSchema.parse(JSON.parse(await readFile(failureFile(pending), 'utf8')));
  } catch {
    return null;
  }
}

export async function takeDependencyFailure(copy: string): Promise<DepsPrep | null> {
  const pending = await pendingDir(copy);
  if (!pending) return null;
  const failure = await dependencyFailure(pending);
  await clearDependencyFailure(pending);
  return failure;
}
