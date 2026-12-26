import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  LIVE_GAP_MS,
  LIVE_SETTLE_MS,
  invalidateLive,
  invalidateLiveSoon,
  liveOrder,
} from './invalidate-live.ts';

const KEY = ['conversations'];

interface Gate {
  started: number;
  release: () => void;
}

function gatedList(client: QueryClient): Gate {
  const waiting: (() => void)[] = [];
  const gate: Gate = {
    started: 0,
    release: () => waiting.shift()?.(),
  };
  const observer = new QueryObserver(client, {
    queryKey: KEY,
    staleTime: Infinity,
    queryFn: () => {
      gate.started += 1;
      const call = gate.started;
      return new Promise<number>((resolve) => waiting.push(() => resolve(call)));
    },
  });
  observer.subscribe(() => undefined);
  return gate;
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function pastGap(): Promise<void> {
  await vi.advanceTimersByTimeAsync(LIVE_GAP_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('invalidateLive', () => {
  it('starts a fetch at once when none is in flight', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
  });

  it('leaves a running fetch alone and follows it with one fetch that started after the last event', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
    await pastGap();
    expect(gate.started).toBe(2);
    gate.release();
    await pastGap();
    expect(gate.started).toBe(3);
    gate.release();
    await pastGap();
    expect(gate.started).toBe(3);
    expect(client.getQueryData(KEY)).toBe(3);
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(false);
  });

  it('holds a second reload of the same data until the gap has passed, then runs it once', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
    await vi.advanceTimersByTimeAsync(LIVE_GAP_MS - 1);
    expect(gate.started).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(gate.started).toBe(3);
    gate.release();
    await pastGap();
    expect(gate.started).toBe(3);
  });

  it('still runs the held reload when the clock does not move', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    await pastGap();
    expect(gate.started).toBe(3);
    now.mockRestore();
  });

  it('does not repeat a first load that an event arrived during', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    expect(gate.started).toBe(1);
    invalidateLive(client, { queryKey: KEY, exact: true });
    gate.release();
    await settle();
    expect(gate.started).toBe(1);
    expect(client.getQueryData(KEY)).toBe(1);
  });

  it('leaves a prefetch of a cached chat nobody is showing to finish by itself', async () => {
    const client = new QueryClient();
    client.setQueryData(KEY, 0);
    let started = 0;
    let release: () => void = () => undefined;
    const prefetch = client.prefetchQuery({
      queryKey: KEY,
      queryFn: () => {
        started += 1;
        return new Promise<number>((resolve) => {
          release = () => resolve(1);
        });
      },
    });
    invalidateLive(client, { queryKey: KEY, exact: true });
    await settle();
    expect(started).toBe(1);
    release();
    await prefetch;
    await pastGap();
    expect(started).toBe(1);
    invalidateLive(client, { queryKey: KEY, exact: true });
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(true);
  });

  it('skips a reload for an event that arrived before the running fetch started', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    const arrived = liveOrder(client);
    void client.refetchQueries({ queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    gate.release();
    await pastGap();
    expect(gate.started).toBe(2);
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    await pastGap();
    expect(gate.started).toBe(2);
  });

  it('reloads for an event that arrived after the last fetch started', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    liveOrder(client);
    void client.invalidateQueries({ queryKey: KEY, exact: true });
    const arrived = liveOrder(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    expect(gate.started).toBe(3);
  });

  it('does not count a fetch that was cancelled before it answered', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    const arrived = liveOrder(client);
    void client.refetchQueries({ queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
    await client.cancelQueries({ queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    expect(gate.started).toBe(3);
  });

  it('reloads when the running fetch it relied on is cancelled', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    const arrived = liveOrder(client);
    void client.refetchQueries({ queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    expect(gate.started).toBe(2);
    await client.cancelQueries({ queryKey: KEY, exact: true });
    await settle();
    expect(gate.started).toBe(3);
    gate.release();
    gate.release();
    await pastGap();
    expect(gate.started).toBe(3);
  });

  it('reloads when the running fetch it relied on fails', async () => {
    const client = new QueryClient();
    let calls = 0;
    let fail = () => {};
    const observer = new QueryObserver(client, {
      queryKey: KEY,
      staleTime: Infinity,
      retry: false,
      queryFn: () => {
        calls += 1;
        if (calls !== 2) return Promise.resolve(calls);
        return new Promise<number>((_resolve, reject) => {
          fail = () => reject(new Error('offline'));
        });
      },
    });
    observer.subscribe(() => undefined);
    await settle();
    const arrived = liveOrder(client);
    void client.refetchQueries({ queryKey: KEY, exact: true });
    invalidateLive(client, { queryKey: KEY, exact: true }, arrived);
    expect(calls).toBe(2);
    fail();
    await settle();
    expect(calls).toBe(3);
    await pastGap();
    expect(calls).toBe(3);
  });

  it('keeps the newest event of a held reload, so an older fetch does not stand in for it', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true }, liveOrder(client));
    void client.refetchQueries({ queryKey: KEY, exact: true });
    gate.release();
    await settle();
    expect(gate.started).toBe(3);
    invalidateLive(client, { queryKey: KEY, exact: true }, liveOrder(client));
    await pastGap();
    expect(gate.started).toBe(4);
  });

  it('a reload asked for soon is dropped when a live event already fetched the data', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLiveSoon(client, { queryKey: KEY, exact: true });
    expect(gate.started).toBe(1);
    invalidateLive(client, { queryKey: KEY, exact: true }, liveOrder(client));
    expect(gate.started).toBe(2);
    gate.release();
    await vi.advanceTimersByTimeAsync(LIVE_SETTLE_MS + LIVE_GAP_MS);
    expect(gate.started).toBe(2);
  });

  it('a reload asked for soon runs by itself when no live event arrives', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLiveSoon(client, { queryKey: KEY, exact: true });
    await vi.advanceTimersByTimeAsync(LIVE_SETTLE_MS - 1);
    expect(gate.started).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(gate.started).toBe(2);
  });
});
