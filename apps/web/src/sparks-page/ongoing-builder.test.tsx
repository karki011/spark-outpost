// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBuilderApi } from './builder-api.ts';
import { forgetClosedBuilder, useOngoingBuilder } from './ongoing-builder.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const builderApi = apiFor(LOCAL_CONNECTION, createBuilderApi);

type Current = Awaited<ReturnType<typeof builderApi.current>>;

const chat = (doneAt: string | null = null) =>
  ({ conversationId: 'chat-1', doneAt }) as unknown as NonNullable<Current>;

function visit(onOngoing: () => void) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useOngoingBuilder(onOngoing), { wrapper });
}

async function settled() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('reopens a chat the user closed and then opened again', async () => {
  vi.spyOn(builderApi, 'current').mockResolvedValue(chat());
  const first = vi.fn();
  const page = visit(first);
  await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
  page.result.current();
  page.unmount();

  const closed = vi.fn();
  const again = visit(closed);
  await waitFor(() => expect(builderApi.current).toHaveBeenCalledTimes(2));
  await settled();
  expect(closed).not.toHaveBeenCalled();
  again.unmount();

  forgetClosedBuilder();
  const reopened = vi.fn();
  visit(reopened);
  await waitFor(() => expect(reopened).toHaveBeenCalledTimes(1));
});

it('never reopens a chat marked Done', async () => {
  vi.spyOn(builderApi, 'current').mockResolvedValue(chat('2026-12-17T00:00:00.000Z'));
  const offered = vi.fn();
  visit(offered);
  await settled();
  expect(offered).not.toHaveBeenCalled();
});

it('keeps a dock closed before the chat loaded from opening when it arrives', async () => {
  let arrive: (value: Current) => void = () => undefined;
  vi.spyOn(builderApi, 'current').mockReturnValue(
    new Promise<Current>((resolve) => {
      arrive = resolve;
    }),
  );
  const offered = vi.fn();
  const page = visit(offered);
  page.result.current();
  arrive(chat());
  await settled();
  expect(offered).not.toHaveBeenCalled();
});
