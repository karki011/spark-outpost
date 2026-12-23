import { executePluginReview } from '../agent-config/user-plugins/review.ts';
import type { ActiveWork } from '../diagnostics/event-loop-lag.ts';
import { executeDigest } from '../digest/execute.ts';
import { executeMeetingNotesRun } from '../meetings/notes-model.ts';
import { executeRecap } from '../recap/execute.ts';
import type { Lease } from '../persistence/jobs.ts';
import { executeSuggestionRun } from '../suggestions/execute.ts';
import type { Exclusive } from '../projects/chat-worktree-sweep.ts';
import { runChatTurn } from './chat-turn.ts';
import type { ChatTurnDeps } from './chat-turn-hooks.ts';
import type { ParkedTurns } from './parked-turns.ts';
import type { BeforeExpiry } from '../compaction/before-expiry.ts';
import type { IdleLimits } from '../companion/assistant-idle.ts';
import type { ResolveTarget } from './queue-drain.ts';

export interface ExecutorOptions extends ChatTurnDeps {
  pollMs?: number;
  recoveryEveryMs?: number;
  activeWork?: ActiveWork;
  queueTarget?: ResolveTarget;
  parked?: ParkedTurns;
  assistantIdleLimits?: IdleLimits;
  beforeExpiry?: BeforeExpiry;
}

export type WorkerOptions = Omit<ExecutorOptions, 'dependencies'> &
  Partial<Pick<ExecutorOptions, 'dependencies'>>;

export interface JobExecutor {
  startQueued(isStopped: () => boolean): Promise<void>;
  settle(): Promise<void>;
  idle(): Promise<void>;
}

async function runLease(options: ExecutorOptions, lease: Lease): Promise<void> {
  const store = options.runStore;
  const run = await store.runKind(lease.runId);
  if (run.kind === 'plugin_review') return executePluginReview(options, lease);
  if (run.kind === 'recap') return executeRecap(options, lease, run.recap);
  if (run.kind === 'meeting_notes') return executeMeetingNotesRun(options, lease);
  if (run.kind === 'chat_suggestions') return executeSuggestionRun(options, lease);
  if (run.kind === 'digest') return executeDigest(options, lease);
  await runChatTurn(options, lease);
  await store.sendNextQueued(lease.runId);
}

export function jobExecutor(
  options: ExecutorOptions,
  exclusive: Exclusive,
  jobEnded: () => void,
): JobExecutor {
  const store = options.runStore;
  const active = new Set<Promise<void>>();

  return {
    async startQueued(isStopped) {
      while (!isStopped()) {
        const lease = await exclusive(() => store.claimNext(options.leaseSeconds));
        if (!lease) return;
        const done = options.activeWork?.begin(`run ${lease.runId}`);
        const task = runLease(options, lease)
          .catch((error) => console.error(`Run ${lease.runId} crashed`, error))
          .finally(() => {
            done?.();
            active.delete(task);
            jobEnded();
          });
        active.add(task);
      }
    },
    async settle() {
      await Promise.allSettled([...active]);
    },
    async idle() {
      while (active.size > 0) await Promise.allSettled([...active]);
    },
  };
}
