import type { RunChange } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { listBackupEnds, listBackups } from '../persistence/run-snapshots.ts';
import { blobAt } from './snapshot.ts';

export type FileFate = 'restore' | 'skip' | 'already';

interface FileStates<T> {
  current: T;
  original: T;
  ended: T | undefined;
}

export function fileFate<T>(states: FileStates<T>, same: (left: T, right: T) => boolean): FileFate {
  if (same(states.current, states.original)) return 'already';
  if (states.ended !== undefined && !same(states.current, states.ended)) return 'skip';
  return 'restore';
}

export function sameContent(left: Buffer | null, right: Buffer | null): boolean {
  if (left === null || right === null) return left === right;
  return left.equals(right);
}

export async function blobsAt(root: string, ref: string | null, targets: readonly RunChange[]) {
  const blobs = new Map<string, string | null>();
  for (const target of targets) {
    blobs.set(target.path, ref ? await blobAt(root, ref, target.path) : null);
  }
  return blobs;
}

export async function changedSinceRun(
  db: Queryable,
  runId: string,
  laterRunIds: readonly string[],
  wanted: ReadonlySet<string>,
  current: ReadonlyMap<string, Buffer | null>,
): Promise<boolean> {
  const ends = (await listBackupEnds(db, runId)).filter((end) => wanted.has(end.path));
  if (ends.length === wanted.size) {
    return ends.some((end) => !sameContent(current.get(end.path) ?? null, end.content));
  }
  for (const laterRunId of laterRunIds) {
    const touched = (await listBackups(db, laterRunId)).some((backup) => wanted.has(backup.path));
    if (touched) return true;
  }
  return false;
}
