import type { QueryClient, QueryKey } from '@tanstack/react-query';

export interface LiveInvalidation {
  queryKey: QueryKey;
  exact?: boolean;
}

export const LIVE_GAP_MS = 400;
export const LIVE_STALL_MS = 15_000;

const trailing = new WeakMap<QueryClient, Set<string>>();
const started = new WeakMap<QueryClient, Map<string, number>>();

function startedOf(client: QueryClient): Map<string, number> {
  const known = started.get(client);
  if (known) return known;
  const created = new Map<string, number>();
  started.set(client, created);
  return created;
}

function trailingOf(client: QueryClient): Set<string> {
  const known = trailing.get(client);
  if (known) return known;
  const created = new Set<string>();
  trailing.set(client, created);
  return created;
}

export function invalidateLive(client: QueryClient, invalidation: LiveInvalidation): void {
  const waiting = trailingOf(client);
  const id = JSON.stringify([invalidation.queryKey, invalidation.exact ?? false]);
  if (waiting.has(id)) return;
  const again = () => {
    waiting.delete(id);
    invalidateLive(client, invalidation);
  };
  const last = startedOf(client);
  const sinceLast = Date.now() - (last.get(id) ?? -Infinity);
  if (sinceLast < LIVE_GAP_MS) {
    waiting.add(id);
    setTimeout(again, LIVE_GAP_MS - sinceLast);
    return;
  }
  const inFlight =
    client.isFetching({
      ...invalidation,
      type: 'active',
      predicate: (query) => query.state.data !== undefined,
    }) > 0;
  const settled = client.invalidateQueries(invalidation, { cancelRefetch: false });
  last.set(id, Date.now());
  if (!inFlight) return;
  waiting.add(id);
  let replaced = false;
  const stalled = setTimeout(() => {
    replaced = true;
    waiting.delete(id);
    last.set(id, Date.now());
    void client.invalidateQueries(invalidation);
  }, LIVE_STALL_MS);
  const follow = () => {
    clearTimeout(stalled);
    if (!replaced) again();
  };
  void settled.then(follow, follow);
}
