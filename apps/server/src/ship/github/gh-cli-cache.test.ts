import { describe, expect, it } from 'vitest';
import { createTtlCache, GH_CLI_TTL_MS } from './gh-cli-cache.ts';

function counted<T>(value: T) {
  let calls = 0;
  return {
    load: async () => {
      calls += 1;
      return value;
    },
    calls: () => calls,
  };
}

function pending() {
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('createTtlCache', () => {
  it('reuses a value within the ttl and reloads after it', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    const source = counted('a');
    await cache.get('k', 0, source.load);
    await cache.get('k', GH_CLI_TTL_MS - 1, source.load);
    expect(source.calls()).toBe(1);
    await cache.get('k', GH_CLI_TTL_MS, source.load);
    expect(source.calls()).toBe(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    const source = counted('a');
    const results = await Promise.all([
      cache.get('k', 0, source.load),
      cache.get('k', 0, source.load),
      cache.get('k', 0, source.load),
    ]);
    expect(results).toEqual(['a', 'a', 'a']);
    expect(source.calls()).toBe(1);
  });

  it('keeps keys apart and forgets one or all on invalidate', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    const source = counted('a');
    await cache.get('one', 0, source.load);
    await cache.get('two', 0, source.load);
    cache.invalidate('one');
    await cache.get('one', 1, source.load);
    await cache.get('two', 1, source.load);
    expect(source.calls()).toBe(3);
    cache.invalidate();
    await cache.get('two', 2, source.load);
    expect(source.calls()).toBe(4);
  });

  it('does not keep a failed load', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    await expect(
      cache.get('k', 0, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const source = counted('a');
    expect(await cache.get('k', 1, source.load)).toBe('a');
    expect(source.calls()).toBe(1);
  });

  it('serves a value stored with set until it expires', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    cache.set('k', 0, 'fresh');
    const source = counted('stale');
    expect(await cache.get('k', 10, source.load)).toBe('fresh');
    expect(source.calls()).toBe(0);
  });

  it('serves the last known value at once and refreshes it once in the background', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    cache.set('k', 0, 'old');
    const refresh = pending();
    let loads = 0;
    const load = () => {
      loads += 1;
      return refresh.promise;
    };
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS - 1, load)).toBe('old');
    expect(loads).toBe(0);
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS, load)).toBe('old');
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS + 1, load)).toBe('old');
    const waiting = cache.get('k', GH_CLI_TTL_MS + 1, load);
    expect(loads).toBe(1);
    refresh.resolve('new');
    expect(await waiting).toBe('new');
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS + 2, load)).toBe('new');
    expect(loads).toBe(1);
  });

  it('waits for the first value when nothing is known', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    expect(await cache.lastKnown('k', 0, counted('a').load)).toBe('a');
  });

  it('drops a refresh that ends after the value was forgotten or replaced', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    for (const change of ['forgotten', 'replaced']) {
      cache.set('k', 0, 'old');
      const refresh = pending();
      await cache.lastKnown('k', GH_CLI_TTL_MS, () => refresh.promise);
      cache.invalidate('k');
      if (change === 'replaced') cache.set('k', GH_CLI_TTL_MS, 'current');
      refresh.resolve('late');
      await refresh.promise;
      const next = await cache.lastKnown('k', GH_CLI_TTL_MS, counted('current').load);
      expect(next).toBe('current');
    }
  });

  it('forgets the last known value when its refresh fails', async () => {
    const cache = createTtlCache<string>(GH_CLI_TTL_MS);
    cache.set('k', 0, 'old');
    const refresh = pending();
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS, () => refresh.promise)).toBe('old');
    refresh.reject(new Error('boom'));
    await expect(refresh.promise).rejects.toThrow('boom');
    expect(await cache.lastKnown('k', GH_CLI_TTL_MS, counted('new').load)).toBe('new');
  });
});
