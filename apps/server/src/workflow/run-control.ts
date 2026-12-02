import type { Lease } from '../persistence/jobs.ts';
import { RUN_SIGNAL_FALLBACK_MS } from '../persistence/run-signals.ts';
import { runStoreOf } from '../run-store/pg-run-store.ts';
import type { TurnDeps } from './agent-turn.ts';

export type StopReason = 'cancelled' | 'quit' | 'lease_lost' | 'approval_timeout';

export interface RunControl {
  signal: AbortSignal;
  reason(): StopReason | null;
  stop(reason: StopReason): void;
  dispose(): void;
}

export function startControl(deps: TurnDeps, lease: Lease, stopNow?: AbortSignal): RunControl {
  const store = runStoreOf(deps);
  const controller = new AbortController();
  let stopReason: StopReason | null = null;
  const stop = (reason: StopReason) => {
    stopReason ??= reason;
    controller.abort();
  };
  const stopFromOutside = () => stop('cancelled');
  if (stopNow?.aborted) stopFromOutside();
  else stopNow?.addEventListener('abort', stopFromOutside, { once: true });
  const renewEveryMs = Math.max(1000, (deps.leaseSeconds * 1000) / 3);
  const heartbeat = setInterval(() => {
    store
      .renewLease(lease, deps.leaseSeconds)
      .then((held) => {
        if (!held) stop('lease_lost');
      })
      .catch(() => undefined);
  }, renewEveryMs);
  const checkCancel = () => {
    store
      .isCancelRequested(lease.runId)
      .then((requested) => {
        if (requested) stop('cancelled');
      })
      .catch(() => undefined);
  };
  const unsubscribe = store.onSignal(lease.runId, checkCancel);
  const cancelWatch = setInterval(checkCancel, deps.cancelPollMs ?? RUN_SIGNAL_FALLBACK_MS);
  checkCancel();
  return {
    signal: controller.signal,
    reason: () => stopReason,
    stop,
    dispose() {
      clearInterval(heartbeat);
      clearInterval(cancelWatch);
      unsubscribe();
      stopNow?.removeEventListener('abort', stopFromOutside);
    },
  };
}
