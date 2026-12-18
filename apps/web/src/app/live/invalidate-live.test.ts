import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { LIVE_GAP_MS, LIVE_STALL_MS, invalidateLive } from './invalidate-live.ts';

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

  it('replaces a reload that has not answered for a long time, with no reload after it when nothing else arrived', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    await pastGap();
    invalidateLive(client, { queryKey: KEY, exact: true });
    expect(gate.started).toBe(2);
    await vi.advanceTimersByTimeAsync(LIVE_STALL_MS);
    expect(gate.started).toBe(3);
    gate.release();
    gate.release();
    await pastGap();
    expect(gate.started).toBe(3);
  });

  it('follows a replaced reload with one more when an event arrived during the wait', async () => {
    const client = new QueryClient();
    const gate = gatedList(client);
    gate.release();
    await settle();
    invalidateLive(client, { queryKey: KEY, exact: true });
    await pastGap();
    invalidateLive(client, { queryKey: KEY, exact: true });
    await vi.advanceTimersByTimeAsync(1000);
    invalidateLive(client, { queryKey: KEY, exact: true });
    await vi.advanceTimersByTimeAsync(LIVE_STALL_MS);
    expect(gate.started).toBe(3);
    gate.release();
    gate.release();
    await pastGap();
    expect(gate.started).toBe(4);
    gate.release();
    await pastGap();
    expect(gate.started).toBe(4);
  });

  it('leaves a newer reload under the same prefix alone when it replaces a stuck one', async () => {
    const client = new QueryClient();
    const stuck = gatedList(client);
    stuck.release();
    await settle();
    invalidateLive(client, { queryKey: KEY });
    await pastGap();
    invalidateLive(client, { queryKey: KEY });
    let newer = 0;
    const observer = new QueryObserver(client, {
      queryKey: [...KEY, 'newer'],
      queryFn: () => {
        newer += 1;
        return new Promise<number>(() => undefined);
      },
    });
    observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(LIVE_STALL_MS);
    expect(stuck.started).toBe(3);
    expect(newer).toBe(1);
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

  it('does not reload a query under the prefix that answered while another stayed stuck', async () => {
    const client = new QueryClient();
    const stuck = gatedList(client);
    stuck.release();
    await settle();
    let answered = 0;
    const observer = new QueryObserver(client, {
      queryKey: [...KEY, 'quick'],
      staleTime: Infinity,
      queryFn: async () => {
        answered += 1;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return answered;
      },
    });
    observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    invalidateLive(client, { queryKey: KEY });
    await pastGap();
    invalidateLive(client, { queryKey: KEY });
    expect(answered).toBe(2);
    await vi.advanceTimersByTimeAsync(LIVE_STALL_MS);
    expect(stuck.started).toBe(3);
    expect(answered).toBe(2);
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
});
