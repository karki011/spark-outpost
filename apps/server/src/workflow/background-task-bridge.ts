import type { TaskStopRequests } from '../providers/provider.ts';
import type { RunRequests } from '../run-store/run-requests.ts';

export interface BackgroundTaskBridge {
  stops: TaskStopRequests;
  keep(taskId: string, path: string): Promise<void>;
  dispose(): void;
}

export function backgroundTaskBridge(
  requests: RunRequests,
  runId: string,
  pollMs: number,
): BackgroundTaskBridge {
  const listeners = new Set<(taskId: string) => Promise<void>>();
  const handling = new Set<string>();
  const kept = new Map<string, string>();

  const handle = async (taskId: string) => {
    handling.add(taskId);
    try {
      for (const listener of listeners) await listener(taskId);
      await requests.clearTaskStop(runId, taskId);
    } finally {
      handling.delete(taskId);
    }
  };
  const poll = async () => {
    if (listeners.size === 0) return;
    const requested = await requests.requestedTaskStops(runId);
    for (const taskId of requested) {
      if (!handling.has(taskId)) void handle(taskId).catch(() => undefined);
    }
  };
  let polling: Promise<void> = Promise.resolve();
  const check = () => {
    polling = polling.then(poll).catch(() => undefined);
  };
  const unsubscribe = requests.onSignal(runId, check);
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
      await requests.keepTaskOutputFile(runId, taskId, path);
      kept.set(taskId, path);
    },
    dispose() {
      clearInterval(timer);
      unsubscribe();
      listeners.clear();
    },
  };
}
