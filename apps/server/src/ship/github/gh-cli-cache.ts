export const GH_CLI_TTL_MS = 60_000;

interface Entry<T> {
  expiresAt: number;
  value: Promise<T>;
  refresh: Promise<T> | null;
}

export interface TtlCache<T> {
  get(key: string, now: number, load: () => Promise<T>): Promise<T>;
  lastKnown(key: string, now: number, load: () => Promise<T>): Promise<T>;
  set(key: string, now: number, value: T): void;
  invalidate(key?: string): void;
}

export function createTtlCache<T>(ttlMs: number): TtlCache<T> {
  const entries = new Map<string, Entry<T>>();
  const forget = (key: string, entry: Entry<T>) => {
    if (entries.get(key) === entry) entries.delete(key);
  };
  const first = (key: string, now: number, load: () => Promise<T>): Promise<T> => {
    const entry: Entry<T> = { expiresAt: now + ttlMs, value: load(), refresh: null };
    entries.set(key, entry);
    entry.value.catch(() => forget(key, entry));
    return entry.value;
  };
  const refreshed = (
    key: string,
    entry: Entry<T>,
    now: number,
    load: () => Promise<T>,
  ): Promise<T> => {
    if (entry.refresh) return entry.refresh;
    const value = load();
    entry.refresh = value;
    value.then(
      () => {
        if (entries.get(key) !== entry) return;
        entries.set(key, { expiresAt: now + ttlMs, value, refresh: null });
      },
      () => forget(key, entry),
    );
    return value;
  };
  return {
    async get(key, now, load) {
      const found = entries.get(key);
      if (!found) return first(key, now, load);
      return found.expiresAt > now ? found.value : refreshed(key, found, now, load);
    },
    async lastKnown(key, now, load) {
      const found = entries.get(key);
      if (!found) return first(key, now, load);
      if (found.expiresAt <= now) void refreshed(key, found, now, load).catch(() => undefined);
      return found.value;
    },
    set(key, now, value) {
      entries.set(key, { expiresAt: now + ttlMs, value: Promise.resolve(value), refresh: null });
    },
    invalidate(key) {
      if (key === undefined) entries.clear();
      else entries.delete(key);
    },
  };
}
