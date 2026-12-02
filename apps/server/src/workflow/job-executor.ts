import { executePluginReview } from '../agent-config/user-plugins/review.ts';
import { isPluginReviewRun } from '../agent-config/user-plugins/review-store.ts';
import type { ActiveWork } from '../diagnostics/event-loop-lag.ts';
import { executeDigest } from '../digest/execute.ts';
import { executeMeetingNotesRun, isMeetingNotesRun } from '../meetings/notes-model.ts';
import { isDigestRun } from '../persistence/digests.ts';
import { recapRunKind } from '../persistence/week-recaps.ts';
import { executeRecap } from '../recap/execute.ts';
import type { Lease } from '../persistence/jobs.ts';
import { runStoreOf } from '../run-store/pg-run-store.ts';
import type { Exclusive } from '../projects/chat-worktree-sweep.ts';
import { runChatTurn } from './chat-turn.ts';
import type { ChatTurnDeps } from './chat-turn-hooks.ts';
import type { ParkedTurns } from './parked-turns.ts';
import type { IdleLimits } from '../companion/assistant-idle.ts';
import { chatTarget, drainQueue, type ResolveTarget } from './queue-drain.ts';

export interface WorkerOptions extends ChatTurnDeps {
  pollMs?: number;
  recoveryEveryMs?: number;
  activeWork?: ActiveWork;
  queueTarget?: ResolveTarget;
  parked?: ParkedTurns;
  assistantIdleLimits?: IdleLimits;
}

export interface JobExecutor {
  startQueued(isStopped: () => boolean): Promise<void>;
  settle(): Promise<void>;
  idle(): Promise<void>;
}

async function runLease(options: WorkerOptions, lease: Lease): Promise<void> {
  if (await isPluginReviewRun(options.db, lease.runId)) return executePluginReview(options, lease);
  const recap = await recapRunKind(options.db, lease.runId);
  if (recap) return executeRecap(options, lease, recap);
  if (await isMeetingNotesRun(options.db, lease.runId)) {
    return executeMeetingNotesRun(options, lease);
  }
  if (await isDigestRun(options.db, lease.runId)) return executeDigest(options, lease);
  await runChatTurn(options, lease);
  await sendNextQueued(options, lease.runId);
}

async function sendNextQueued(options: WorkerOptions, runId: string): Promise<void> {
  const { rows } = await options.db.query<{ conversation_id: string }>(
    'SELECT conversation_id FROM runs WHERE id = $1 AND parent_run_id IS NULL',
    [runId],
  );
  const conversationId = rows[0]?.conversation_id;
  if (!conversationId) return;
  await drainQueue(options.db, conversationId, queueTarget(options)).catch((error: unknown) =>
    console.error(`Could not send the queued message for chat ${conversationId}`, error),
  );
}

export function queueTarget(options: WorkerOptions): ResolveTarget {
  return options.queueTarget ?? chatTarget(options.db);
}

export function jobExecutor(
  options: WorkerOptions,
  exclusive: Exclusive,
  wake: () => void,
): JobExecutor {
  const store = runStoreOf(options);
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
            wake();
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
