import type { QueryClient, QueryKey } from '@tanstack/react-query';

export interface LiveInvalidation {
  queryKey: QueryKey;
  exact?: boolean;
}

export const LIVE_GAP_MS = 400;
export const LIVE_STALL_MS = 15_000;

const trailing = new WeakMap<QueryClient, Set<string>>();
const started = new WeakMap<QueryClient, Map<string, number>>();

const unanswered = new WeakMap<QueryClient, Set<string>>();

function missedOf(client: QueryClient): Set<string> {
  const known = unanswered.get(client);
  if (known) return known;
  const created = new Set<string>();
  unanswered.set(client, created);
  return created;
}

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
  const missed = missedOf(client);
  if (waiting.has(id)) {
    missed.add(id);
    return;
  }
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
  const fetching = new Set(
    client
      .getQueryCache()
      .findAll({
        ...invalidation,
        type: 'active',
        fetchStatus: 'fetching',
        predicate: (query) => query.state.data !== undefined,
      })
      .map((query) => query.queryHash),
  );
  const inFlight = fetching.size > 0;
  const settled = client.invalidateQueries(invalidation, { cancelRefetch: false });
  last.set(id, Date.now());
  if (!inFlight) return;
  waiting.add(id);
  missed.delete(id);
  let replaced = false;
  const stalled = setTimeout(() => {
    replaced = true;
    waiting.delete(id);
    last.set(id, Date.now());
    void client.invalidateQueries({
      ...invalidation,
      predicate: (query) => fetching.has(query.queryHash),
    });
  }, LIVE_STALL_MS);
  const follow = () => {
    clearTimeout(stalled);
    if (!replaced || missed.delete(id)) again();
  };
  void settled.then(follow, follow);
}
