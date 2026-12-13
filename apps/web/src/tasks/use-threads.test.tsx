// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useThreadStatus } from './use-threads.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useThreadStatus', () => {
  it('is loading until the threads answer', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    const { result } = renderHook(() => useThreadStatus('parent', 'thread'), { wrapper });
    expect(result.current).toBe('loading');
  });

  it('stops loading when the threads fail to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"down"}', { status: 500 })),
    );
    const { result } = renderHook(() => useThreadStatus('parent', 'thread'), { wrapper });
    await waitFor(() => expect(result.current).toBeNull());
  });
});
