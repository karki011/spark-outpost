import type { ChatSettings } from '@spark-outpost/contracts';

export interface DraftDefaults {
  get: () => Promise<ChatSettings>;
  current: () => ChatSettings | null;
  settled: () => Promise<void>;
  onChange: (listener: () => void) => () => void;
}

const noop = () => undefined;

export function createDraftDefaults(load: () => Promise<ChatSettings>): DraftDefaults {
  let known: ChatSettings | null = null;
  let loading: Promise<ChatSettings> | null = null;
  const listeners = new Set<() => void>();

  const refresh = (): Promise<ChatSettings> => {
    loading ??= load()
      .then((next) => {
        const changed = known !== null && JSON.stringify(next) !== JSON.stringify(known);
        known = next;
        if (changed) for (const listener of listeners) listener();
        return next;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  };

  return {
    get: () => {
      if (known === null) return refresh();
      void refresh().catch(() => undefined);
      return Promise.resolve(known);
    },
    current: () => known,
    settled: () => (loading ? loading.then(noop, noop) : Promise.resolve()),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
