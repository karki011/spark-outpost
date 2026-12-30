// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { createAttentionApi, attentionKey } from './attention-api.ts';
import { useHandledAttention, useMarkAttention, useReadChat } from './use-attention.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const attentionApi = apiFor(LOCAL_CONNECTION, createAttentionApi);

const CHAT = '11111111-1111-4111-8111-111111111111';

function setup() {
  const client = new QueryClient();
  client.setQueryData(attentionKey, { items: [] });
  client.setQueryData(teammateKeys.all, { teammates: [], starters: [] });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated === true;
  return { wrapper, stale };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('marking an item read or set aside refreshes Spark states with the inbox', async () => {
  vi.spyOn(attentionApi, 'mark').mockResolvedValue(null);
  const { wrapper, stale } = setup();
  const { result } = renderHook(() => useMarkAttention(), { wrapper });

  act(() => result.current(['run-done:abc'], 'set-aside'));

  await waitFor(() => expect(stale(teammateKeys.all)).toBe(true));
  expect(stale(attentionKey)).toBe(true);
});

it('reading a chat refreshes Spark states with the inbox', async () => {
  vi.spyOn(attentionApi, 'readChat').mockResolvedValue(null);
  const { wrapper, stale } = setup();
  const { result } = renderHook(() => useReadChat(), { wrapper });

  act(() => result.current(CHAT));

  await waitFor(() => expect(stale(teammateKeys.all)).toBe(true));
  expect(stale(attentionKey)).toBe(true);
});

it('a failed mark still refreshes Spark states', async () => {
  vi.spyOn(attentionApi, 'mark').mockRejectedValue(new Error('offline'));
  const { wrapper, stale } = setup();
  const { result } = renderHook(() => useMarkAttention(), { wrapper });

  act(() => result.current(['run-done:abc'], 'read'));

  await waitFor(() => expect(stale(teammateKeys.all)).toBe(true));
});

it('a handled item refreshes Spark states', async () => {
  const { wrapper, stale } = setup();
  const { result } = renderHook(() => useHandledAttention(), { wrapper });

  act(() => result.current('approval:abc'));

  await waitFor(() => expect(stale(teammateKeys.all)).toBe(true));
});
