import { rm } from 'node:fs/promises';
import { relative, isAbsolute } from 'node:path';
import { sweepRemovedCampLines } from '../memory/camp/removed.ts';
import { sweepSuggested } from '../memory/suggested/store.ts';
import type { Db } from '../persistence/db.ts';
import {
  forgetWorkdir,
  idleWorkdirs,
  sweepProviderSessions,
  type SweepLimits,
} from '../persistence/provider-sessions.ts';
import { SESSION_WORKDIR_ROOT } from './session-decision.ts';
import { DEFAULT_SWEEP_LIMITS } from './turn-session.ts';

function insideWorkdirRoot(path: string): boolean {
  const inside = relative(SESSION_WORKDIR_ROOT, path);
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
}

export async function removeWorkdirs(paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    if (insideWorkdirRoot(path)) await rm(path, { recursive: true, force: true });
  }
}

export async function sweepSessions(
  db: Db,
  limits: SweepLimits = DEFAULT_SWEEP_LIMITS,
  inUse: readonly string[] = [],
): Promise<number> {
  const closed = await sweepProviderSessions(db, limits);
  await sweepRemovedCampLines(db);
  await sweepSuggested(db, new Date());
  for (const workdir of await idleWorkdirs(db, limits.idleMs)) {
    if (inUse.includes(workdir)) continue;
    await removeWorkdirs([workdir]);
    await forgetWorkdir(db, workdir);
  }
  return closed;
}
