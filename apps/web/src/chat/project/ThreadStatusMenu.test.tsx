// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, ThreadSettled } from '@spark-outpost/contracts';
import { chat } from '../../test/chat-fixtures.ts';
import { threadKeys } from '../../tasks/use-threads.ts';
import { ThreadStatusMenu } from './ThreadStatusMenu.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const THREAD = '0c000000-0000-4000-8000-00000000000a';
const settled = (extra: Partial<ThreadSettled> = {}): ThreadSettled => ({
  at: '2026-12-20T10:00:00.000Z',
  by: 'user',
  reason: null,
  approvalId: null,
  ...extra,
});

function thread(extra: Partial<NonNullable<ConversationSummary['thread']>> = {}) {
  return chat(THREAD, {
    title: 'Order emails',
    parent: { id: 'camp', title: 'Orders refactor' },
    thread: { position: 0, status: 'ready_for_review', ...extra },
  });
}

function renderMenu(shown: ConversationSummary) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(threadKeys.of('camp'), {
    threads: [{ id: THREAD, pullRequest: { number: 815, state: 'open' } }],
  });
  render(
    <QueryClientProvider client={client}>
      <ThreadStatusMenu chat={shown} />
    </QueryClientProvider>,
  );
  const button = screen.getByRole('button', { name: /^Thread status: / });
  fireEvent.click(button);
  return button;
}

function answer(status: number, body: unknown) {
  const fetched = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

describe('ThreadStatusMenu', () => {
  it('names the status and says what Settle leaves alone', () => {
    const button = renderMenu(thread());
    expect(button.textContent).toBe('Ready for review');
    const item = screen.getByRole('menuitem', { name: /^Settle, Marks it done\./ });
    expect(item.textContent).toContain('PR #815 stay as they are');
    expect(screen.queryByText(/close PR/i)).toBeNull();
  });

  it('says that settling a working thread stops its turn', () => {
    renderMenu(thread({ status: 'working' }));
    expect(screen.getByRole('menuitem', { name: /Stops its turn/ })).toBeTruthy();
  });

  it('settles the thread itself', async () => {
    const fetched = answer(500, { error: 'down' });
    renderMenu(thread());
    fireEvent.click(screen.getByRole('menuitem', { name: /^Settle/ }));
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(String(fetched.mock.calls[0]![0])).toContain(`/api/threads/${THREAD}/settle`);
  });

  it('keeps the menu open with the reason when settling fails', async () => {
    answer(409, { error: 'That chat is not a thread.' });
    renderMenu(thread());
    fireEvent.click(screen.getByRole('menuitem', { name: /^Settle/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('not a thread');
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('offers Reopen on a settled thread and says who settled it', async () => {
    const fetched = answer(500, { error: 'down' });
    renderMenu(
      thread({ status: 'done', settled: settled({ by: 'agent', reason: 'PR #815 merged' }) }),
    );
    expect(screen.queryByRole('menuitem', { name: /^Settle/ })).toBeNull();
    expect(screen.getByText(/agent · PR #815 merged/)).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reopen' }));
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(String(fetched.mock.calls[0]![0])).toContain(`/api/threads/${THREAD}/reopen`);
  });
});
