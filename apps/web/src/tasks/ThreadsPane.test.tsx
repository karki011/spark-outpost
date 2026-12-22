// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenThreadContext } from '../chat/split/open-thread.ts';
import { threadRow } from '../chat/threads/thread-row-fixture.ts';
import { ThreadsPane } from './ThreadsPane.tsx';

const PARENT = '11111111-1111-4111-8111-111111111111';
const row = threadRow({
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Order emails',
  status: 'ready_for_review',
});
const settled = {
  ...row,
  status: 'done' as const,
  settled: { at: '2026-12-21T10:00:00.000Z', by: 'user' as const, reason: null, approvalId: null },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  let current = row;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith('/settle')) current = settled;
      if (path.endsWith('/reopen')) current = row;
      return path.endsWith('/threads')
        ? Response.json({ threads: [current] })
        : Response.json({ parentId: PARENT, thread: current });
    }),
  );
  const openThread = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <OpenThreadContext value={openThread}>
        <ThreadsPane conversationId={PARENT} open onOpenChat={vi.fn()} />
      </OpenThreadContext>
    </QueryClientProvider>,
  );
  return openThread;
}

describe('settling from the Threads tab', () => {
  it('moves the row to Done with who settled it, keeps focus, and Reopen undoes it', async () => {
    show();
    const settle = await screen.findByRole('button', { name: 'Settle: Order emails' });
    expect(settle.title).toContain('Marks it done.');
    settle.focus();
    fireEvent.click(settle);
    const done = await screen.findByRole('region', { name: /^Done/ });
    expect(within(done).getByText('Settled by you')).toBeTruthy();
    const reopen = within(done).getByRole('button', { name: 'Reopen: Order emails' });
    await waitFor(() => expect(document.activeElement).toBe(reopen));
    fireEvent.click(reopen);
    expect(await screen.findByRole('region', { name: /^Ready for review/ })).toBeTruthy();
    expect(screen.queryByText('Settled by you')).toBeNull();
  });

  it('opens a thread beside its camp conversation', async () => {
    const openThread = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Order emails' }));
    expect(openThread).toHaveBeenCalledExactlyOnceWith(row.id, PARENT);
  });
});
