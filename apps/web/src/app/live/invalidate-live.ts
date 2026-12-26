import type { QueryClient, QueryKey } from '@tanstack/react-query';

export interface LiveInvalidation {
  queryKey: QueryKey;
  exact?: boolean;
}

export const LIVE_GAP_MS = 400;
export const LIVE_SETTLE_MS = 150;

interface LiveState {
  waiting: Map<string, number>;
  cooling: Set<string>;
  queued: Map<string, number>;
  relying: Map<string, number>;
  started: Map<string, number>;
  loaded: Map<string, number>;
  order: number;
}

const states = new WeakMap<QueryClient, LiveState>();

function stateOf(client: QueryClient): LiveState {
  const known = states.get(client);
  if (known) return known;
  const created: LiveState = {
    waiting: new Map(),
    cooling: new Set(),
    queued: new Map(),
    relying: new Map(),
    started: new Map(),
    loaded: new Map(),
    order: 0,
  };
  states.set(client, created);
  client.getQueryCache().subscribe((event) => {
    const hash = event.query.queryHash;
    if (event.type === 'removed') {
      created.started.delete(hash);
      created.loaded.delete(hash);
    }
    if (event.type !== 'updated') return;
    if (event.action.type === 'fetch') {
      created.order += 1;
      created.started.set(hash, created.order);
    }
    if (event.action.type === 'success' && !event.action.manual) {
      created.loaded.set(hash, created.started.get(hash) ?? 0);
    }
  });
  return created;
}

export function liveOrder(client: QueryClient): number {
  return stateOf(client).order;
}

function loadedSince(client: QueryClient, invalidation: LiveInvalidation, since: number): boolean {
  const { started, loaded } = stateOf(client);
  const queries = client.getQueryCache().findAll(invalidation);
  return (
    queries.length > 0 &&
    queries.every((query) => {
      const hash = query.queryHash;
      if (query.state.fetchStatus === 'fetching') return (started.get(hash) ?? 0) > since;
      return (loaded.get(hash) ?? 0) > since && !query.state.isInvalidated;
    })
  );
}

function latest(known: number | undefined, since: number): number {
  return known === undefined ? since : Math.max(known, since);
}

function fetching(client: QueryClient, invalidation: LiveInvalidation): boolean {
  return client
    .getQueryCache()
    .findAll(invalidation)
    .some((query) => query.state.fetchStatus === 'fetching');
}

function checkWhenSettled(
  client: QueryClient,
  invalidation: LiveInvalidation,
  id: string,
  since: number,
): void {
  const { relying } = stateOf(client);
  const known = relying.get(id);
  relying.set(id, latest(known, since));
  if (known !== undefined) return;
  const stop = client.getQueryCache().subscribe(() => {
    if (fetching(client, invalidation)) return;
    stop();
    const wanted = relying.get(id) ?? since;
    relying.delete(id);
    queueMicrotask(() => invalidateLive(client, invalidation, wanted));
  });
}

function coolDown(client: QueryClient, invalidation: LiveInvalidation, id: string): void {
  const { cooling, queued } = stateOf(client);
  cooling.add(id);
  setTimeout(() => {
    cooling.delete(id);
    const since = queued.get(id);
    if (since === undefined) return;
    queued.delete(id);
    invalidateLive(client, invalidation, since);
  }, LIVE_GAP_MS);
}

export function invalidateLive(
  client: QueryClient,
  invalidation: LiveInvalidation,
  since: number = liveOrder(client),
): void {
  const id = JSON.stringify([invalidation.queryKey, invalidation.exact ?? false]);
  if (loadedSince(client, invalidation, since)) {
    if (fetching(client, invalidation)) checkWhenSettled(client, invalidation, id, since);
    return;
  }
  const { waiting, cooling, queued } = stateOf(client);
  if (waiting.has(id)) {
    waiting.set(id, latest(waiting.get(id), since));
    return;
  }
  if (cooling.has(id)) {
    queued.set(id, latest(queued.get(id), since));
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
  waiting.set(id, since);
  const again = () => {
    const wanted = latest(waiting.get(id), since);
    waiting.delete(id);
    invalidateLive(client, invalidation, wanted);
  };
  void settled.then(again, again);
}

export function invalidateLiveSoon(client: QueryClient, invalidation: LiveInvalidation): void {
  const since = liveOrder(client);
  setTimeout(() => invalidateLive(client, invalidation, since), LIVE_SETTLE_MS);
}
