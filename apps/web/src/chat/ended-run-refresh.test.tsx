// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/client.ts';
import { invalidateLive } from '../app/live/invalidate-live.ts';
import { ENDED_REFRESH_TRIES, useEndedRunRefresh } from './ended-run-refresh.ts';

const CHAT = 'chat-1';
const KEY = queryKeys.conversation(CHAT);

interface Loads {
  client: QueryClient;
  started: () => number;
  finish: (status: string) => void;
}

function chatLoads(): Loads {
  const client = new QueryClient();
  const waiting: ((status: string) => void)[] = [];
  let started = 0;
  const observer = new QueryObserver(client, {
    queryKey: KEY,
    staleTime: Infinity,
    queryFn: () => {
      started += 1;
      return new Promise<string>((resolve) => waiting.push(resolve));
    },
  });
  observer.subscribe(() => undefined);
  return { client, started: () => started, finish: (status) => waiting.shift()?.(status) };
}

function mounted(client: QueryClient, ended: boolean) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ stale }) => useEndedRunRefresh(CHAT, stale), {
    wrapper,
    initialProps: { stale: ended },
  });
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a turn whose stream ended while the saved chat still lists it as running', () => {
  it('loads the chat again after a first load that the end arrived during', async () => {
    const loads = chatLoads();
    const view = mounted(loads.client, false);
    invalidateLive(loads.client, { queryKey: KEY, exact: true });
    view.rerender({ stale: true });
    await pass(1_000);
    expect(loads.started()).toBe(1);

    await act(async () => loads.finish('running'));
    await pass(10);

    expect(loads.started()).toBe(2);
    await act(async () => loads.finish('succeeded'));
    view.rerender({ stale: false });
    await pass(60_000);
    expect(loads.started()).toBe(2);
  });

  it('loads nothing while the chat agrees with its stream', async () => {
    const loads = chatLoads();
    mounted(loads.client, false);
    await act(async () => loads.finish('running'));
    await pass(60_000);

    expect(loads.started()).toBe(1);
  });

  it('watches the chat for loads only while a turn has ended that way', async () => {
    const loads = chatLoads();
    await act(async () => loads.finish('running'));
    const cache = loads.client.getQueryCache();
    const view = mounted(loads.client, false);
    expect(cache.hasListeners()).toBe(false);

    view.rerender({ stale: true });
    expect(cache.hasListeners()).toBe(true);

    view.rerender({ stale: false });
    expect(cache.hasListeners()).toBe(false);
  });

  it('tries again more slowly while the chat still says running, then stops', async () => {
    const loads = chatLoads();
    await act(async () => loads.finish('running'));
    mounted(loads.client, true);

    for (let load = 0; load < ENDED_REFRESH_TRIES + 3; load += 1) {
      await pass(60_000);
      await act(async () => loads.finish('running'));
    }

    expect(loads.started()).toBe(1 + ENDED_REFRESH_TRIES);
  });

  it('starts over for the next turn that ends the same way', async () => {
    const loads = chatLoads();
    await act(async () => loads.finish('running'));
    const view = mounted(loads.client, true);
    await pass(10);
    await act(async () => loads.finish('succeeded'));
    view.rerender({ stale: false });
    const before = loads.started();

    view.rerender({ stale: true });
    await pass(1_000);

    expect(loads.started()).toBe(before + 1);
  });
});
