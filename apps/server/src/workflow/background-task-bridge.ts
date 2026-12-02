import {
  clearTaskStop,
  keepTaskOutputFile,
  requestedTaskStops,
} from '../persistence/background-tasks.ts';
import type { Db } from '../persistence/db.ts';
import { onRunSignal } from '../persistence/run-signals.ts';
import type { TaskStopRequests } from '../providers/provider.ts';

export interface BackgroundTaskBridge {
  stops: TaskStopRequests;
  keep(taskId: string, path: string): Promise<void>;
  dispose(): void;
}

export function backgroundTaskBridge(db: Db, runId: string, pollMs: number): BackgroundTaskBridge {
  const listeners = new Set<(taskId: string) => Promise<void>>();
  const handling = new Set<string>();
  const kept = new Map<string, string>();

  const handle = async (taskId: string) => {
    handling.add(taskId);
    try {
      for (const listener of listeners) await listener(taskId);
      await clearTaskStop(db, runId, taskId);
    } finally {
      handling.delete(taskId);
    }
  };
  const poll = async () => {
    if (listeners.size === 0) return;
    const requested = await requestedTaskStops(db, runId);
    for (const taskId of requested) {
      if (!handling.has(taskId)) void handle(taskId).catch(() => undefined);
    }
  };
  let polling: Promise<void> = Promise.resolve();
  const check = () => {
    polling = polling.then(poll).catch(() => undefined);
  };
  const unsubscribe = onRunSignal(runId, check);
  const timer = setInterval(check, pollMs);

  return {
    stops: {
      subscribe(listener) {
        listeners.add(listener);
        check();
        return () => listeners.delete(listener);
      },
    },
    async keep(taskId, path) {
      if (kept.get(taskId) === path) return;
      await keepTaskOutputFile(db, runId, taskId, path);
      kept.set(taskId, path);
    },
    dispose() {
      clearInterval(timer);
      unsubscribe();
      listeners.clear();
    },
  };
}
