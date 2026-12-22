import path from 'node:path';
import { PLACE_STEPS } from '@spark-outpost/contracts';
import { allChatWorktreesInUse } from '../persistence/chat-worktrees.ts';
import type { Db } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import {
  unfinishedDependencies,
  type DependencyJobs,
  type DepsJob,
  type DepsResult,
} from '../projects/dependency-jobs.ts';
import { exists } from '../projects/dependency-lock.ts';
import { lockfileFingerprint } from '../projects/deps-install.ts';
import { git } from '../projects/snapshot.ts';
import { nodeModulesFolders, type DepsPrep } from '../projects/worktree-deps.ts';
import type { Append } from '../workflow/agent-turn.ts';
import { planNote } from '../workflow/plan-recorder.ts';
import type { RunControl } from '../workflow/run-control.ts';
import { auditDepsPrep, installingNote } from './deps-audit.ts';
import type { PlaceSteps } from './place-steps.ts';

export interface PlaceTurn {
  append: Append;
  lease: Lease;
  control: Pick<RunControl, 'signal' | 'stop'>;
}

export interface PlaceDependencies {
  db: Db;
  dependencies: DependencyJobs;
}

async function sameLockfile(main: string, copy: string): Promise<boolean> {
  const [mainLock, copyLock] = await Promise.all([
    lockfileFingerprint(main),
    lockfileFingerprint(copy),
  ]);
  return !mainLock || !copyLock || mainLock === copyLock;
}

async function nodeModulesIgnored(main: string, copy: string): Promise<boolean> {
  const folders = new Set(['', ...(await nodeModulesFolders(main))]);
  const paths = [...folders].map((folder) => `${path.posix.join(folder, 'node_modules')}/`);
  const ignored = await git(copy, ['check-ignore', '--', ...paths]).catch(() => '');
  return ignored.split('\n').filter(Boolean).length === paths.length;
}

export async function canPrepareBehind({ main, copy }: DepsJob): Promise<boolean> {
  return (await sameLockfile(main, copy)) && (await nodeModulesIgnored(main, copy));
}

function aborted(signal: AbortSignal): Promise<null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
  });
}

export function turnDependencies(
  deps: PlaceDependencies,
  turn: PlaceTurn,
  steps: PlaceSteps,
  alwaysWait: boolean,
): (job: DepsJob) => Promise<DepsPrep | null> {
  const { append, lease, control } = turn;
  const jobs = deps.dependencies;
  const audited = async (work: Promise<DepsResult>, copy: string): Promise<DepsResult> => {
    const result = await work;
    if (result.prep && result.outcome !== 'stopped') {
      await auditDepsPrep(deps.db, lease, result.prep, copy).catch(() => null);
    }
    return result;
  };
  return async (job) => {
    if (!(await exists(path.join(job.copy, 'package.json')))) return null;
    const wait = alwaysWait || !(await canPrepareBehind(job));
    const work = audited(
      jobs.start(job.copy, {
        ...job,
        onInstall: (command) => void planNote(append, installingNote(command)).catch(() => null),
      }),
      job.copy,
    );
    if (!wait) {
      await steps.close(false);
      await planNote(append, PLACE_STEPS.background);
      return null;
    }
    steps.enter('install');
    const result = await Promise.race([work, aborted(control.signal)]);
    if (!result) {
      await jobs.stop(job.copy);
      return null;
    }
    if (result.outcome === 'stopped') control.stop('quit');
    return result.prep;
  };
}

export async function resumeUnfinishedDependencies(db: Db, jobs: DependencyJobs): Promise<void> {
  for (const { repoRoot: main, path: copy } of await allChatWorktreesInUse(db)) {
    if (await unfinishedDependencies(copy).catch(() => false))
      void jobs.start(copy, { main, copy });
  }
}
