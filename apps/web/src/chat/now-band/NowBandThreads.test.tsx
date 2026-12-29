// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationDetail, Run, ThreadRow } from '@spark-outpost/contracts';
import { threadKeys } from '../../tasks/use-threads.ts';
import { OpenThreadContext } from '../split/open-thread.ts';
import { createStatusStore } from '../status/status-store.ts';
import { threadRow } from '../threads/thread-row-fixture.ts';
import { OpenThreadsContext } from '../threads/threads-tab-context.ts';
import type { StopControl } from '../use-stop.ts';
import { NowBand } from './NowBand.tsx';

afterEach(cleanup);

const CHAT = '00000000-0000-4000-8000-0000000000c1';
const TURN = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000000a${n}`;

const PAGE = threadRow({
  id: id(1),
  title: 'Orders page',
  status: 'needs_you',
  position: 2,
  why: 'Asked: keep the old URL?',
});
const DOCS = threadRow({ id: id(2), title: 'Orders docs', status: 'working', position: 0 });
const REFUND = threadRow({ id: id(3), title: 'Payments refund', status: 'held', position: 1 });
const API = threadRow({ id: id(4), title: 'Orders API', status: 'ready_for_review', position: 3 });
const OLD = threadRow({ id: id(5), title: 'Old page', status: 'done', position: 4 });

function chat(running: boolean): ConversationDetail {
  const now = new Date().toISOString();
  const turn = {
    id: TURN,
    status: running ? 'running' : 'succeeded',
    parentRunId: null,
    cancelRequested: false,
    createdAt: now,
    startedAt: now,
  } as Run;
  return {
    conversation: { id: CHAT, threadCount: 5 },
    runs: [turn],
    orchestrations: {},
    activity: {},
    messages: [],
    approvals: [],
    backgroundTasks: {},
  } as unknown as ConversationDetail;
}

interface Shown {
  client: QueryClient;
  stop: StopControl;
  openChat: ReturnType<typeof vi.fn>;
  openThread: ReturnType<typeof vi.fn>;
  openTab: ReturnType<typeof vi.fn>;
}

function show(threads: ThreadRow[], running = false, split = true): Shown {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(threadKeys.of(CHAT), { threads });
  const stop: StopControl = { stopping: false, error: null, stop: vi.fn() };
  const openChat = vi.fn();
  const openThread = vi.fn();
  const openTab = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <div className="composer">
        <textarea aria-label="Message" />
      </div>
      <OpenThreadContext value={split ? openThread : null}>
        <OpenThreadsContext value={openTab}>
          <NowBand
            detail={chat(running)}
            store={createStatusStore()}
            stop={stop}
            onOpenChat={openChat}
          />
        </OpenThreadsContext>
      </OpenThreadContext>
    </QueryClientProvider>,
  );
  return { client, stop, openChat, openThread, openTab };
}

const band = () => screen.getByRole('region', { name: 'Running in this chat' });
const toggle = () => within(band()).getByRole('button', { expanded: false });
const threadList = () => within(band()).getByRole('list', { name: 'Live threads' });

describe('live threads in the band above the message box', () => {
  it('adds the thread count to the line of a running turn, and Stop turn stays', () => {
    const view = show([PAGE, DOCS, REFUND, API, OLD], true);
    expect(toggle().textContent).toContain('Turn · starting');
    expect(toggle().textContent).toContain('3 threads · 1 needs you');
    fireEvent.click(within(band()).getByRole('button', { name: 'Stop turn' }));
    expect(view.stop.stop).toHaveBeenCalledOnce();
  });

  it('stays for the threads when no turn runs and names the one that needs you', () => {
    show([PAGE, DOCS, REFUND, API, OLD]);
    expect(toggle().textContent).toContain('3 threads going · Orders page needs you');
    expect(within(band()).queryByRole('button', { name: 'Stop turn' })).toBeNull();
  });

  it('reads a single live thread as its title and status word', () => {
    show([threadRow({ ...DOCS, title: 'CP-54564 remove legacy migration docs' }), OLD]);
    expect(toggle().textContent).toBe('CP-54564 remove legacy migration docs · Working');
  });

  it('unfolds one row per live thread, needs you first, with Answer and Open', () => {
    const view = show([PAGE, DOCS, REFUND, API, OLD]);
    fireEvent.click(toggle());
    const rows = within(threadList()).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Orders page',
      'Orders docs',
      'Payments refund',
    ]);
    expect(rows[0]!.textContent).toContain('Needs you · Asked: keep the old URL?');
    expect(rows[1]!.textContent).toContain('Working');
    expect(rows[2]!.textContent).toContain('Held');
    expect(within(band()).queryByRole('list', { name: 'Running now' })).toBeNull();
    fireEvent.click(within(threadList()).getByRole('button', { name: 'Answer: Orders page' }));
    expect(view.openThread).toHaveBeenCalledWith(PAGE.id, CHAT);
    fireEvent.click(within(threadList()).getByRole('button', { name: 'Open: Orders docs' }));
    expect(view.openThread).toHaveBeenLastCalledWith(DOCS.id, CHAT);
    expect(view.openChat).not.toHaveBeenCalled();
  });

  it('opens the thread as the whole chat where there is no split chat', () => {
    const view = show([DOCS], false, false);
    fireEvent.click(toggle());
    fireEvent.click(within(threadList()).getByRole('button', { name: 'Open: Orders docs' }));
    expect(view.openChat).toHaveBeenCalledWith(DOCS.id);
  });

  it('folds the ready threads into one line that opens the Threads tab', () => {
    const view = show([DOCS, API, threadRow({ ...API, id: id(6), title: 'Search' })]);
    fireEvent.click(toggle());
    expect(band().textContent).toContain('2 ready for review');
    expect(within(threadList()).queryByText('Orders API')).toBeNull();
    fireEvent.click(within(band()).getByRole('button', { name: 'Open the Threads tab' }));
    expect(view.openTab).toHaveBeenCalledOnce();
  });

  it('lists the running turn above the threads when unfolded', () => {
    show([PAGE, DOCS], true);
    fireEvent.click(toggle());
    expect(within(band()).getByRole('list', { name: 'Running now' })).toBeTruthy();
    expect(within(threadList()).getAllByRole('listitem')).toHaveLength(2);
    expect(within(band()).getByRole('button', { name: 'Stop turn' })).toBeTruthy();
  });

  it('closes with Esc and gives the focus back to the line', () => {
    show([DOCS, REFUND]);
    fireEvent.click(toggle());
    const open = within(threadList()).getByRole('button', { name: 'Open: Orders docs' });
    open.focus();
    fireEvent.keyDown(open, { key: 'Escape' });
    expect(within(band()).queryByRole('list', { name: 'Live threads' })).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });

  it('moves the focus to the line when the focused thread stops being live', async () => {
    const view = show([DOCS, REFUND]);
    fireEvent.click(toggle());
    within(threadList()).getByRole('button', { name: 'Open: Orders docs' }).focus();
    act(() => {
      view.client.setQueryData(threadKeys.of(CHAT), {
        threads: [{ ...DOCS, status: 'done' }, REFUND],
      });
    });
    await waitFor(() =>
      expect(document.activeElement).toBe(within(band()).getByRole('button', { expanded: true })),
    );
  });

  it('moves the focus to the message box when the last live thread ends', async () => {
    const view = show([DOCS]);
    fireEvent.click(toggle());
    within(threadList()).getByRole('button', { name: 'Open: Orders docs' }).focus();
    act(() => {
      view.client.setQueryData(threadKeys.of(CHAT), { threads: [{ ...DOCS, status: 'done' }] });
    });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message' })),
    );
  });

  it('leaves the focus alone when it is elsewhere as a thread ends', async () => {
    const view = show([DOCS, REFUND]);
    fireEvent.click(toggle());
    const held = within(threadList()).getByRole('button', { name: 'Open: Payments refund' });
    held.focus();
    act(() => {
      view.client.setQueryData(threadKeys.of(CHAT), {
        threads: [{ ...DOCS, status: 'done' }, REFUND],
      });
    });
    await waitFor(() => expect(within(threadList()).getAllByRole('listitem')).toHaveLength(1));
    expect(document.activeElement).toBe(held);
  });

  it('says aloud how many threads are going and which needs you', async () => {
    show([PAGE, DOCS]);
    expect(await screen.findByText('2 threads going. Orders page needs you')).toBeTruthy();
  });

  it('is gone when no thread is live and no turn runs', () => {
    show([API, OLD]);
    expect(screen.queryByRole('region', { name: 'Running in this chat' })).toBeNull();
  });
});
