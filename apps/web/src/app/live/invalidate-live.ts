import type { Query, QueryClient, QueryKey } from '@tanstack/react-query';

export interface LiveInvalidation {
  queryKey: QueryKey;
  exact?: boolean;
}

export const LIVE_GAP_MS = 400;
export const LIVE_STALL_MS = 15_000;

interface LiveState {
  waiting: Set<string>;
  missed: Set<string>;
  cooling: Set<string>;
  queued: Set<string>;
}

const states = new WeakMap<QueryClient, LiveState>();

function stateOf(client: QueryClient): LiveState {
  const known = states.get(client);
  if (known) return known;
  const created = {
    waiting: new Set<string>(),
    missed: new Set<string>(),
    cooling: new Set<string>(),
    queued: new Set<string>(),
  };
  states.set(client, created);
  return created;
}

function lastAnswer(query: Query): string {
  return `${query.state.dataUpdatedAt}:${query.state.errorUpdatedAt}`;
}

function coolDown(client: QueryClient, invalidation: LiveInvalidation, id: string): void {
  const { cooling, queued } = stateOf(client);
  cooling.add(id);
  setTimeout(() => {
    cooling.delete(id);
    if (queued.delete(id)) invalidateLive(client, invalidation);
  }, LIVE_GAP_MS);
}

export function invalidateLive(client: QueryClient, invalidation: LiveInvalidation): void {
  const { waiting, missed, cooling, queued } = stateOf(client);
  const id = JSON.stringify([invalidation.queryKey, invalidation.exact ?? false]);
  if (waiting.has(id)) {
    missed.add(id);
    return;
  }
  if (cooling.has(id)) {
    queued.add(id);
    return;
  }
  const again = () => {
    waiting.delete(id);
    invalidateLive(client, invalidation);
  };
  const fetching = new Map(
    client
      .getQueryCache()
      .findAll({
        ...invalidation,
        type: 'active',
        fetchStatus: 'fetching',
        predicate: (query) => query.state.data !== undefined,
      })
      .map((query) => [query.queryHash, lastAnswer(query)]),
  );
  const inFlight = fetching.size > 0;
  const settled = client.invalidateQueries(invalidation, { cancelRefetch: false });
  coolDown(client, invalidation, id);
  if (!inFlight) return;
  waiting.add(id);
  missed.delete(id);
  let replaced = false;
  const stalled = setTimeout(() => {
    replaced = true;
    waiting.delete(id);
    void client.invalidateQueries({
      ...invalidation,
      predicate: (query) =>
        query.state.fetchStatus === 'fetching' &&
        fetching.get(query.queryHash) === lastAnswer(query),
    });
    coolDown(client, invalidation, id);
  }, LIVE_STALL_MS);
  const follow = () => {
    clearTimeout(stalled);
    if (!replaced || missed.delete(id)) again();
  };
  void settled.then(follow, follow);
}
