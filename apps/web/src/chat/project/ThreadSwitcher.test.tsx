// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, ThreadStatus } from '@spark-outpost/contracts';
import { chat } from '../../test/chat-fixtures.ts';
import { threadKeys } from '../../tasks/use-threads.ts';
import { OpenThreadContext, OpenThreadIdsContext } from '../split/open-thread.ts';
import { ThreadSwitcher } from './ThreadSwitcher.tsx';

afterEach(cleanup);

const ROWS: readonly [string, ThreadStatus][] = [
  ['Orders API', 'ready_for_review'],
  ['Orders docs', 'working'],
  ['Orders page', 'needs_you'],
  ['Order emails', 'done'],
];

const docs = chat('Orders docs', {
  parent: { id: 'camp', title: 'Orders refactor' },
  thread: { position: 1, status: 'working' },
});

function open(shown: ConversationSummary, onScreen: readonly string[], rows = ROWS) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(threadKeys.of('camp'), {
    threads: rows.map(([title, status], position) => ({ id: title, title, status, position })),
  });
  const openThread = vi.fn();
  const onOpenChat = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <OpenThreadContext value={openThread}>
        <OpenThreadIdsContext value={onScreen}>
          <ThreadSwitcher chat={shown} onOpenChat={onOpenChat} />
        </OpenThreadIdsContext>
      </OpenThreadContext>
    </QueryClientProvider>,
  );
  return { openThread, onOpenChat };
}

const button = () => screen.getByRole('button', { name: '2 of 4 threads of Orders refactor' });

describe('ThreadSwitcher', () => {
  it('lists the threads of the camp conversation, most urgent first, with their status', () => {
    open(docs, ['camp', docs.id]);
    expect(button().textContent).toBe('2 of 4');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual([
      'Orders pageNeeds you',
      'Orders docsWorking',
      'Orders APIReady for review',
      'Order emailsDone',
    ]);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ]);
  });

  it('switches in the side pane while the camp conversation is on screen', () => {
    const { openThread, onOpenChat } = open(docs, ['camp', docs.id]);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Orders page/ }));
    expect(openThread).toHaveBeenCalledExactlyOnceWith('Orders page', 'camp');
    expect(onOpenChat).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('stays full width when the thread is open on its own', () => {
    const { openThread, onOpenChat } = open(docs, [docs.id]);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Orders page/ }));
    expect(onOpenChat).toHaveBeenCalledExactlyOnceWith('Orders page');
    expect(openThread).not.toHaveBeenCalled();
  });

  it('closes on Escape and gives focus back', () => {
    open(docs, [docs.id]);
    fireEvent.click(button());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('is absent for an only thread and for one whose camp conversation is gone', () => {
    open(docs, [docs.id], ROWS.slice(1, 2));
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    const { parent, ...orphan } = docs;
    open({ ...orphan, formerParent: { title: parent!.title } }, [docs.id]);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
