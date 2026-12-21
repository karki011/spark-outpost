import path from 'node:path';
import type { RunChange } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { overlappingRunsOnRoot, runWrites } from '../persistence/run-writes.ts';
import { relativeInside } from './path-policy.ts';

export const AMBIGUOUS_REASON =
  'Another chat worked in this folder at the same time and commands ran that Spark cannot trace, so it cannot tell which changes are this run’s. Use Revert file on each file instead.';

export interface Attribution {
  own: ReadonlySet<string>;
  others: ReadonlySet<string>;
  ranShell: boolean;
  othersRanShell: boolean;
}

export type Owner = 'own' | 'shared' | 'other' | 'unsure';

export interface Attributed<T> {
  files: T[];
  ambiguous: boolean;
}

function relativePaths(root: string, paths: readonly string[]): Set<string> {
  const relative = paths.flatMap((each) => relativeInside(root, path.resolve(root, each)) ?? []);
  return new Set(relative);
}

export async function runAttribution(
  db: Queryable,
  runId: string,
  root: string,
): Promise<Attribution | null> {
  const overlapping = await overlappingRunsOnRoot(db, runId, root);
  if (overlapping.length === 0) return null;
  const mine = await runWrites(db, runId);
  const theirs = await Promise.all(overlapping.map((other) => runWrites(db, other)));
  return {
    own: relativePaths(root, mine.paths),
    others: relativePaths(
      root,
      theirs.flatMap((writes) => writes.paths),
    ),
    ranShell: mine.ranShell,
    othersRanShell: theirs.some((writes) => writes.ranShell),
  };
}

export function ownerOf(relative: string, attribution: Attribution | null): Owner {
  if (!attribution) return 'own';
  const own = attribution.own.has(relative);
  const other = attribution.others.has(relative);
  if (own && other) return 'shared';
  if (own) return attribution.othersRanShell ? 'unsure' : 'own';
  if (other) return 'other';
  return attribution.ranShell ? 'unsure' : 'other';
}

export function attribute<T extends RunChange>(
  files: readonly T[],
  attribution: Attribution | null,
): Attributed<T> {
  const attributed: Attributed<T> = { files: [], ambiguous: false };
  for (const file of files) {
    const owner = ownerOf(file.path, attribution);
    if (owner === 'other') continue;
    attributed.files.push(file);
    if (owner === 'unsure') attributed.ambiguous = true;
  }
  return attributed;
}

export async function attributeRunChanges<T extends RunChange>(
  db: Queryable,
  runId: string,
  root: string,
  files: readonly T[],
): Promise<Attributed<T>> {
  return attribute(files, await runAttribution(db, runId, root));
}
