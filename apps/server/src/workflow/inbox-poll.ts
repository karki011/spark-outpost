import { onRunSignal } from '../persistence/run-signals.ts';

export interface InboxPoll {
  wake(): void;
  stop(): void;
  settled(): Promise<void>;
}

export function pollInbox(
  runIds: readonly string[],
  pollMs: number,
  poll: () => Promise<void>,
): InboxPoll {
  let polling: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  const pollUntilQuiet = async () => {
    do {
      again = false;
      await poll().catch(() => undefined);
    } while (again && !stopped);
  };
  const start = () => {
    if (stopped) return;
    polling ??= pollUntilQuiet().finally(() => {
      polling = null;
      if (again) start();
    });
  };
  const wake = () => {
    again = true;
    start();
  };
  const timer = setInterval(start, pollMs);
  const unsubscribe = [...new Set(runIds)].map((runId) => onRunSignal(runId, wake));
  return {
    wake,
    stop() {
      stopped = true;
      clearInterval(timer);
      for (const leave of unsubscribe) leave();
    },
    async settled() {
      await polling;
    },
  };
}
