// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useMoveTicket } from './MoveMenu.tsx';
import { createTicketsApi } from './tickets-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const ticketsApi = apiFor(LOCAL_CONNECTION, createTicketsApi);

afterEach(() => {
  vi.restoreAllMocks();
});

function twoControls() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => ({
      menu: useMoveTicket('linear', 'ENG-1', 'Linear'),
      box: useMoveTicket('linear', 'ENG-1', 'Linear'),
    }),
    { wrapper },
  );
}

it('sends one move per ticket while the first is still in flight, from either control', async () => {
  let finish = () => {};
  const transition = vi.spyOn(ticketsApi, 'transition').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ outcome: 'skipped', message: 'Held' } as never);
      }),
  );
  const { result } = twoControls();

  act(() => {
    result.current.box.move('in_progress');
    result.current.menu.move('done');
  });
  await waitFor(() => expect(result.current.menu.pending).toBe(true));
  expect(result.current.box.pending).toBe(true);
  expect(transition).toHaveBeenCalledTimes(1);

  await act(async () => finish());
  await waitFor(() => expect(result.current.menu.pending).toBe(false));

  act(() => {
    result.current.menu.move('done');
    result.current.box.move('in_progress');
  });
  await waitFor(() => expect(transition).toHaveBeenCalledTimes(2));
  expect(transition).toHaveBeenLastCalledWith('linear', 'ENG-1', 'done');
  await act(async () => finish());
});
