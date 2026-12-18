import type { QueryClient, QueryKey } from '@tanstack/react-query';

export interface LiveInvalidation {
  queryKey: QueryKey;
  exact?: boolean;
}

export const LIVE_GAP_MS = 400;

interface LiveState {
  waiting: Set<string>;
  cooling: Set<string>;
  queued: Set<string>;
}

const states = new WeakMap<QueryClient, LiveState>();

function stateOf(client: QueryClient): LiveState {
  const known = states.get(client);
  if (known) return known;
  const created = {
    waiting: new Set<string>(),
    cooling: new Set<string>(),
    queued: new Set<string>(),
  };
  states.set(client, created);
  return created;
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
  const { waiting, cooling, queued } = stateOf(client);
  const id = JSON.stringify([invalidation.queryKey, invalidation.exact ?? false]);
  if (waiting.has(id)) return;
  if (cooling.has(id)) {
    queued.add(id);
    return;
  }
  const inFlight =
    client.isFetching({
      ...invalidation,
      type: 'active',
      predicate: (query) => query.state.data !== undefined,
    }) > 0;
  const settled = client.invalidateQueries(invalidation, { cancelRefetch: false });
  coolDown(client, invalidation, id);
  if (!inFlight) return;
  waiting.add(id);
  const again = () => {
    waiting.delete(id);
    invalidateLive(client, invalidation);
  };
  void settled.then(again, again);
}
