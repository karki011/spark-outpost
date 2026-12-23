import path from 'node:path';
import { PLACE_STEPS } from '@spark-outpost/contracts';
import { allChatWorktreesInUse, chatWorktreeAt } from '../persistence/chat-worktrees.ts';
import { latestTopRunId } from '../persistence/runs.ts';
import type { Db } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import {
  blockedDependencies,
  unfinishedDependencies,
  type DependencyJobs,
  type DepsJob,
  type DepsResult,
} from '../projects/dependency-jobs.ts';
import { takeDependencyFailure } from '../projects/dependency-failure.ts';
import { exists } from '../projects/dependency-lock.ts';
import { switchedDependencies } from '../projects/dependency-switch.ts';
import { lockfileFingerprint } from '../projects/deps-install.ts';
import { git } from '../projects/snapshot.ts';
import { nodeModulesFolders, type DepsPrep } from '../projects/worktree-deps.ts';
import type { Append } from '../workflow/agent-turn.ts';
import { planNote } from '../workflow/plan-recorder.ts';
import type { RunControl } from '../workflow/run-control.ts';
import { auditDepsPrep, auditDepsPrepOutsideTurn, installingNote } from './deps-audit.ts';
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
  return mainLock === copyLock;
}

async function nodeModulesIgnored(main: string, copy: string): Promise<boolean> {
  const folders = new Set(['', ...(await nodeModulesFolders(main))]);
  const paths = [...folders].map((folder) => `${path.posix.join(folder, 'node_modules')}/`);
  const ignored = await git(copy, ['check-ignore', '--', ...paths]).catch(() => '');
  return ignored.split('\n').filter(Boolean).length === paths.length;
}

export async function canPrepareBehind({ main, copy }: DepsJob): Promise<boolean> {
  return (
    !(await switchedDependencies(copy)) &&
    !(await blockedDependencies(copy)) &&
    (await sameLockfile(main, copy)) &&
    (await nodeModulesIgnored(main, copy))
  );
}

function aborted(signal: AbortSignal): Promise<null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
  });
}

export interface TurnDependencies {
  prepare(job: DepsJob): Promise<DepsPrep | null>;
  catchUp(copy: string): Promise<DepsPrep | null>;
}

export function turnDependencies(
  deps: PlaceDependencies,
  turn: PlaceTurn,
  steps: PlaceSteps,
  alwaysWait: boolean,
): TurnDependencies {
  const { append, lease, control } = turn;
  const jobs = deps.dependencies;
  const audit = (prep: DepsPrep, copy: string) =>
    auditDepsPrep(deps.db, lease, prep, copy).catch(() => null);
  const audited = async (work: Promise<DepsResult>, copy: string): Promise<DepsResult> => {
    const result = await work;
    if (result.prep) await audit(result.prep, copy);
    return result;
  };
  const prepare = async (job: DepsJob): Promise<DepsPrep | null> => {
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
    if (result.outcome === 'failed') await takeDependencyFailure(job.copy);
    return result.prep;
  };
  return {
    prepare,
    async catchUp(copy) {
      if (await unfinishedDependencies(copy)) {
        const main = (await chatWorktreeAt(deps.db, copy))?.repoRoot ?? copy;
        return prepare({ main, copy });
      }
      const failure = await takeDependencyFailure(copy);
      if (failure) await audit(failure, copy);
      return failure;
    },
  };
}

export async function prepareOutsideTurn(
  db: Db,
  jobs: DependencyJobs,
  conversationId: string,
  job: DepsJob & { owner: string },
): Promise<void> {
  const { owner, main, copy } = job;
  try {
    const runId = await latestTopRunId(db, conversationId);
    const { prep } = await jobs.start(owner, { main, copy });
    if (runId && prep) await auditDepsPrepOutsideTurn(db, runId, prep, copy);
  } catch (error) {
    console.error('Could not record how dependencies were prepared', error);
  }
}

export async function resumeUnfinishedDependencies(db: Db, jobs: DependencyJobs): Promise<void> {
  for (const { conversationId, repoRoot: main, path: copy } of await allChatWorktreesInUse(db)) {
    if (conversationId && (await unfinishedDependencies(copy).catch(() => false)))
      void prepareOutsideTurn(db, jobs, conversationId, { owner: copy, main, copy });
  }
}
