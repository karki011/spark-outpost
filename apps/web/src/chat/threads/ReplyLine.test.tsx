// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, ThreadRow } from '@spark-outpost/contracts';
import { ChatPaneContext, SINGLE_PANE } from '../split/chat-pane.ts';
import { OpenThreadContext, OpenThreadIdsContext } from '../split/open-thread.ts';
import { queryKeys } from '../../api/client.ts';
import { chat } from '../../test/chat-fixtures.ts';
import { ReplyLine } from './ReplyLine.tsx';
import { threadRow } from './thread-row-fixture.ts';
import { OpenThreadsContext } from './threads-tab-context.ts';

const PARENT = '11111111-1111-4111-8111-111111111111';
const id = (digit: number) => `${String(digit).repeat(8)}-2222-4222-8222-222222222222`;

const pull = {
  number: 812,
  url: 'https://github.com/acme/shop/pull/812',
  state: 'open' as const,
  checks: 'passing' as const,
};
const API = threadRow({
  id: id(1),
  title: 'Orders API',
  status: 'ready_for_review',
  position: 0,
  pullRequest: pull,
});
const DOCS = threadRow({ id: id(2), title: 'Orders docs', status: 'working', position: 1 });
const PAGE = threadRow({ id: id(3), title: 'Orders page', status: 'needs_you', position: 2 });
const TESTS = threadRow({ id: id(4), title: 'E2E tests', status: 'held', position: 3 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(
  rows: ThreadRow[],
  answers: Record<string, () => Response> = {},
  chats: ConversationSummary[] = [],
) {
  const state = { rows };
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    const answer = Object.entries(answers).find(([end]) => path.endsWith(end))?.[1];
    if (answer) return answer();
    if (path.endsWith(`/conversations/${PARENT}/threads`)) {
      return Response.json({ threads: state.rows });
    }
    if (path.endsWith('/conversations')) return Response.json(chats);
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  return { state, fetch };
}

interface ShowOptions {
  openThread?: (threadId: string, parentId: string) => void;
  onScreen?: readonly string[];
  openTab?: () => void;
  onOpenChat?: (id: string) => void;
}

const startOf = (row: ThreadRow) => ({ id: row.id, title: row.title, held: row.status === 'held' });

function show(started: readonly ThreadRow[], options: ShowOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ChatPaneContext value={{ ...SINGLE_PANE, idSuffix: '-split' }}>
        <OpenThreadContext value={options.openThread ?? null}>
          <OpenThreadIdsContext value={options.onScreen ?? []}>
            <OpenThreadsContext value={options.openTab ?? null}>
              <ReplyLine
                parentId={PARENT}
                threads={started.map(startOf)}
                onOpenChat={options.onOpenChat ?? vi.fn()}
              />
            </OpenThreadsContext>
          </OpenThreadIdsContext>
        </OpenThreadContext>
      </ChatPaneContext>
    </QueryClientProvider>,
  );
  return client;
}

const line = () => screen.getByRole('button', { name: /^\d+ threads?/ });

describe('the reply line', () => {
  it('counts the live threads, most urgent first', async () => {
    serve([API, DOCS, PAGE, TESTS]);
    show([API, DOCS, PAGE, TESTS]);
    await waitFor(() =>
      expect(line().textContent).toBe('4 threads 1 needs you · 1 working · 1 ready · 1 held'),
    );
  });

  it('counts only the threads its own turn started', async () => {
    serve([API, DOCS, PAGE]);
    show([API, DOCS]);
    await waitFor(() => expect(line().textContent).toBe('2 threads 1 working · 1 ready'));
  });

  it('names a single thread with its status and pull request', async () => {
    serve([API]);
    show([API]);
    await waitFor(() =>
      expect(line().textContent).toBe('1 thread Orders API · Ready for review · PR #812'),
    );
  });

  it('unfolds and folds in place, with an id of its own pane', async () => {
    serve([API, DOCS, PAGE]);
    show([API, DOCS, PAGE]);
    await waitFor(() => expect(line().textContent).toContain('1 needs you'));
    expect(line().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(line());
    expect(line().getAttribute('aria-expanded')).toBe('true');
    const foldId = line().getAttribute('aria-controls')!;
    expect(foldId.endsWith('-split')).toBe(true);
    const rows = within(document.getElementById(foldId)!).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.trl-title')?.textContent)).toEqual([
      'Orders page',
      'Orders docs',
      'Orders API',
    ]);
    expect(within(rows[0]!).getByText('Needs you')).toBeTruthy();
    expect(
      within(rows[2]!)
        .getByRole('link', { name: /^PR #812/ })
        .getAttribute('href'),
    ).toBe(pull.url);
    fireEvent.click(line());
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('opens a thread beside its camp conversation and marks the one on screen', async () => {
    serve([API, DOCS]);
    const openThread = vi.fn();
    show([API, DOCS], { openThread, onScreen: [DOCS.id] });
    fireEvent.click(line());
    const docs = await screen.findByRole('button', { name: /^Orders docs\s*Working/ });
    expect(docs.getAttribute('aria-current')).toBe('true');
    const api = screen.getByRole('button', { name: /^Orders API/ });
    expect(api.getAttribute('aria-current')).toBeNull();
    fireEvent.click(api);
    expect(openThread).toHaveBeenCalledExactlyOnceWith(API.id, PARENT);
  });

  it('opens a thread as a chat while the list is still loading', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    const onOpenChat = vi.fn();
    show([API, DOCS], { onOpenChat });
    fireEvent.click(line());
    fireEvent.click(screen.getByRole('button', { name: 'Orders docs' }));
    expect(onOpenChat).toHaveBeenCalledExactlyOnceWith(DOCS.id);
  });

  it('shows a deleted thread by its title only', async () => {
    serve([API]);
    show([API, DOCS]);
    fireEvent.click(line());
    await screen.findByRole('button', { name: /^Orders API/ });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Orders docs' })).toBeNull());
    expect(screen.getByText('Orders docs')).toBeTruthy();
  });

  it('keeps a deleted thread as text while the lists are read again', async () => {
    serve([API]);
    const client = show([API, DOCS]);
    fireEvent.click(line());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Orders docs' })).toBeNull());
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    void client.invalidateQueries({ queryKey: ['threads'] });
    void client.invalidateQueries({ queryKey: queryKeys.conversations });
    await waitFor(() => expect(client.isFetching()).toBe(2));
    expect(screen.queryByRole('button', { name: 'Orders docs' })).toBeNull();
    expect(screen.getByText('Orders docs')).toBeTruthy();
  });

  it('still counts and opens threads that moved to the chat continued from this one', async () => {
    const next = '99999999-9999-4999-8999-999999999999';
    const parent = { id: next, title: 'Orders refactor (continued)' };
    serve(
      [],
      { [`/conversations/${next}/threads`]: () => Response.json({ threads: [DOCS, PAGE] }) },
      [chat(DOCS.id, { parent }), chat(PAGE.id, { parent })],
    );
    const openThread = vi.fn();
    show([DOCS, PAGE], { openThread });
    await waitFor(() => expect(line().textContent).toBe('2 threads 1 needs you · 1 working'));
    fireEvent.click(line());
    fireEvent.click(screen.getByRole('button', { name: /^Orders page\s*Needs you/ }));
    expect(openThread).toHaveBeenCalledExactlyOnceWith(PAGE.id, PARENT);
  });

  it('names the held threads until they start, and keeps the Threads tab within reach', async () => {
    serve([API, { ...TESTS, status: 'working' }, DOCS]);
    const openTab = vi.fn();
    show([API, TESTS, DOCS], { openTab });
    fireEvent.click(line());
    expect(screen.getByText('Held until what they wait for has reported: E2E tests')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/^Held until/)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Open the Threads tab' }));
    expect(openTab).toHaveBeenCalledOnce();
  });

  it('settles a thread from its row, drops it from the counts and offers Reopen', async () => {
    const settled = {
      ...API,
      status: 'done' as const,
      settled: {
        at: '2026-12-21T10:00:00.000Z',
        by: 'user' as const,
        reason: null,
        approvalId: null,
      },
    };
    const { state, fetch } = serve([API, DOCS], {
      [`/threads/${API.id}/settle`]: () => {
        state.rows = [settled, DOCS];
        return Response.json({ parentId: PARENT, thread: settled });
      },
      [`/threads/${API.id}/reopen`]: () => {
        state.rows = [API, DOCS];
        return Response.json({ parentId: PARENT, thread: API });
      },
    });
    show([API, DOCS]);
    fireEvent.click(line());
    const settle = await screen.findByRole('button', { name: 'Settle: Orders API' });
    expect(settle.title).toContain('Its branch and PR #812 stay as they are.');
    settle.focus();
    fireEvent.click(settle);
    const reopen = await screen.findByRole('button', { name: 'Reopen: Orders API' });
    expect(document.activeElement).toBe(reopen);
    expect(line().textContent).toBe('2 threads 1 working');
    expect(fetch.mock.calls.some(([input]) => String(input).endsWith('/settle'))).toBe(true);
    fireEvent.click(reopen);
    expect(await screen.findByRole('button', { name: 'Settle: Orders API' })).toBeTruthy();
    expect(line().textContent).toBe('2 threads 1 working · 1 ready');
  });

  it('offers no one-click Settle on a thread whose turn it would stop', async () => {
    serve([API, DOCS]);
    show([API, DOCS]);
    fireEvent.click(line());
    expect(await screen.findByRole('button', { name: 'Settle: Orders API' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Settle: Orders docs/ })).toBeNull();
  });

  it('says why a thread could not be settled and leaves it as it was', async () => {
    serve([API], {
      '/settle': () => Response.json({ error: 'Spark could not stop its turn.' }, { status: 409 }),
    });
    show([API]);
    fireEvent.click(line());
    fireEvent.click(await screen.findByRole('button', { name: 'Settle: Orders API' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Spark could not stop its turn.');
    expect(screen.getByRole('button', { name: 'Settle: Orders API' })).toBeTruthy();
  });
});

it('shows live assignments and lets the user fold the list', async () => {
  const row: ThreadRow = {
    ...DOCS,
    startedWith: {
      ...DOCS.startedWith,
      provider: 'claude',
      model: 'haiku',
      routing: { tier: 'light', purpose: 'check', automatic: true, reason: 'Shared work.' },
    },
  };
  serve([row, TESTS]);
  show([row, TESTS]);
  await screen.findByText(/Claude · .* · Light/);
  fireEvent.click(line());
  expect(screen.queryByText(/Claude · .* · Light/)).toBeNull();
});
