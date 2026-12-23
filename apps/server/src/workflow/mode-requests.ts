import type { ModeRequests } from '../providers/provider.ts';
import type { RunRequests } from '../run-store/run-requests.ts';

export interface ModeRequestWatch extends ModeRequests {
  dispose(): void;
}

export function watchModeRequests(
  requests: Pick<RunRequests, 'requestedMode' | 'onSignal'>,
  runId: string,
  pollMs: number,
): ModeRequestWatch {
  const listeners = new Set<(mode: string) => unknown>();
  let last: string | null = null;
  let started = false;
  let unheard: string | null = null;
  const poll = async () => {
    const mode = await requests.requestedMode(runId);
    if (!started) {
      started = true;
      last = mode;
      return;
    }
    if (mode === null || mode === last) return;
    last = mode;
    if (listeners.size === 0) unheard = mode;
    await Promise.all([...listeners].map((listener) => listener(mode)));
  };
  let polling: Promise<void> = Promise.resolve();
  const check = () => {
    polling = polling.then(poll).catch(() => undefined);
    return polling;
  };
  const settled = async () => {
    let latest = check();
    await latest;
    while (latest !== polling) {
      latest = polling;
      await latest;
    }
  };
  void check();
  const unsubscribe = requests.onSignal(runId, () => void check());
  const timer = setInterval(() => void check(), pollMs);
  return {
    subscribe(listener) {
      listeners.add(listener);
      const missed = unheard;
      unheard = null;
      if (missed !== null) {
        const applied = listener(missed);
        polling = polling.then(async () => void (await applied)).catch(() => undefined);
      }
      return () => listeners.delete(listener);
    },
    settled,
    dispose() {
      clearInterval(timer);
      unsubscribe();
      listeners.clear();
    },
  };
}
