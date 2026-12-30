import { resumeDue } from '../usage/handoff.ts';
import { cleanOrphanedCopies } from '../orchestration/solo-copy.ts';
import { startWorktreeSweeper } from '../projects/chat-worktree-sweep.ts';
import { recoverExpiredLeases } from './recovery.ts';
import { sweepRunCheckouts } from '../crew-flows/pr-checkout.ts';
import { sweepRoundCheckouts } from '../pr-follow-up/round-place.ts';
import { sweepReviewStepCopies } from '../chat-files/research-copies.ts';
import { settleStrandedRuns } from '../crew-flows/run-records.ts';
import { sweepSessions } from './session-sweep.ts';
import { assistantIdleCompaction } from '../companion/assistant-idle.ts';
import { summariesBeforeExpiry } from '../compaction/before-expiry.ts';
import { chatTarget, drainWaiting, type ResolveTarget } from './queue-drain.ts';
import { answerWaitingPlans } from '../plans/plan-queue-answer.ts';
import { watchLiveSessions } from './live-sessions.ts';
import { jobExecutor, type WorkerOptions } from './job-executor.ts';
import { resumeUnfinishedDependencies } from '../orchestration/place-dependencies.ts';
import { preparedLine } from '../orchestration/deps-audit.ts';
import { dependencyJobs } from '../projects/dependency-jobs.ts';
import { wakeableSleep } from './wakeable-sleep.ts';

export type { WorkerOptions };

function queueTarget(options: WorkerOptions): ResolveTarget {
  return options.queueTarget ?? chatTarget(options.db);
}

export const WORKER_IDLE_POLL_MS = 5_000;
export const WORKER_RECOVERY_EVERY_MS = 15_000;

export interface Worker {
  wake(): void;
  stop(): Promise<void>;
  idle(): Promise<void>;
}

export function startWorker(given: WorkerOptions): Worker {
  const assistantIdle =
    given.assistantIdle ??
    assistantIdleCompaction(given.db, given.providers, given.assistantIdleLimits);
  const dependencies =
    given.dependencies ??
    dependencyJobs({
      ended: (result) => {
        if (result.outcome !== 'nothing') console.log(preparedLine(result));
      },
    });
  const beforeExpiry = given.beforeExpiry ?? summariesBeforeExpiry(given);
  const options = { ...given, assistantIdle, beforeExpiry, dependencies };
  let stopped = false;
  let lastRecovery = 0;
  const { wake, sleep } = wakeableSleep();

  const sweeper = startWorktreeSweeper(options.db);
  const live = watchLiveSessions(options.db, options.providers, queueTarget(options), wake);
  const executor = jobExecutor(options, sweeper.exclusive, () => {
    wake();
    if (!stopped) void live.startWaitingCycles();
  });

  void resumeUnfinishedDependencies(options.db, dependencies).catch((error: unknown) =>
    console.error('Could not resume preparing dependencies', error),
  );

  const recover = async () => {
    const done = options.activeWork?.begin('recovery sweep');
    try {
      await recoverExpiredLeases(options.db);
      await settleStrandedRuns(options.db);
      await sweepRunCheckouts(options.db).catch((error: unknown) => {
        console.error('Could not remove workflow pull request checkouts', error);
      });
      await sweepRoundCheckouts(options.db).catch((error: unknown) => {
        console.error('Could not remove pull request follow-up checkouts', error);
      });
      if (options.researchCopies) {
        await sweepReviewStepCopies(options.db, options.researchCopies).catch((error: unknown) =>
          console.error('Could not remove review step repo copies', error),
        );
      }
      await cleanOrphanedCopies(options.db);
      await live.sweep();
      await resumeDue(options.db).catch((e: unknown) => console.error('Usage resume failed', e));
      await sweepSessions(options.db, options.sessionLimits, live.workdirs());
      await assistantIdle.sweep();
      await beforeExpiry.sweep();
      await answerWaitingPlans(options.db);
      await drainWaiting(options.db, queueTarget(options));
    } finally {
      done?.();
    }
  };
  let recovering: Promise<void> | null = null;
  const recoverBeside = () => {
    if (recovering || Date.now() - lastRecovery < (options.recoveryEveryMs ?? 5000)) return;
    lastRecovery = Date.now();
    recovering = recover()
      .catch((error: unknown) => console.error('Worker recovery sweep error', error))
      .finally(() => {
        recovering = null;
        wake();
      });
  };

  const loop = (async () => {
    while (!stopped) {
      recoverBeside();
      try {
        await executor.startQueued(() => stopped);
      } catch (error) {
        console.error('Worker loop error', error);
      }
      await sleep(options.pollMs ?? 1000);
    }
  })();

  return {
    wake,
    async stop() {
      stopped = true;
      wake();
      await loop;
      await recovering;
      await sweeper.stop();
      await beforeExpiry.stop();
      options.parked?.quit();
      await dependencies.stopAll();
      await executor.settle();
      await live.closeAll();
    },
    idle: executor.idle,
  };
}
