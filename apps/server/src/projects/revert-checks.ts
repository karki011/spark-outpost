import type { RunChange } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { listBackupEnds, listBackups } from '../persistence/run-snapshots.ts';
import {
  EXECUTABLE_MODE,
  REGULAR_MODE,
  entryAt,
  git,
  worktreeEntry,
  type GitEntry,
} from './snapshot.ts';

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

type Entries = Map<string, GitEntry | null>;

export async function entriesAt(
  root: string,
  ref: string | null,
  targets: readonly RunChange[],
): Promise<Entries> {
  const entries: Entries = new Map();
  for (const target of targets) {
    entries.set(target.path, ref ? await entryAt(root, ref, target.path) : null);
  }
  return entries;
}

export async function worktreeEntries(root: string, targets: readonly RunChange[]) {
  const entries: Entries = new Map();
  for (const target of targets) entries.set(target.path, await worktreeEntry(root, target.path));
  return entries;
}

export function blobsOf(entries: ReadonlyMap<string, GitEntry | null>): Map<string, string | null> {
  return new Map([...entries].map(([relative, entry]) => [relative, entry?.blob ?? null]));
}

export type SameEntry = (left: GitEntry | null, right: GitEntry | null) => boolean;

export function sameEntryWhen(fileMode: boolean): SameEntry {
  const mode = (entry: GitEntry) =>
    fileMode || entry.mode !== EXECUTABLE_MODE ? entry.mode : REGULAR_MODE;
  return (left, right) => {
    if (left === null || right === null) return left === right;
    return left.blob === right.blob && mode(left) === mode(right);
  };
}

export async function sameEntryIn(root: string): Promise<SameEntry> {
  const setting = await git(root, ['config', '--bool', 'core.fileMode']).catch(() => 'true');
  return sameEntryWhen(setting.trim() !== 'false');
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
