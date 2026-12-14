// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryHistoryState, MemoryInventory, MemoryPreview } from '@spark-outpost/contracts';
import { HistoryPreview } from './HistoryPreview.tsx';

const INVENTORY: MemoryInventory = {
  range: '30d',
  includeArchived: false,
  coverage: {
    chats: 28,
    read: 6,
    unreadable: 0,
    left: 22,
    exclusions: [
      { reason: 'terminal', chats: 2 },
      { reason: 'archived', chats: 1 },
    ],
  },
  messages: 40,
  oldest: '2026-11-20T10:00:00.000Z',
  newest: '2026-12-13T10:00:00.000Z',
  destinations: [
    { target: { kind: 'about_me' }, chats: 25 },
    { target: { kind: 'spark', sparkId: 'j', name: 'Juniper' }, chats: 3 },
  ],
  estimate: {
    chats: 22,
    batches: 4,
    inputTokens: 9000,
    outputTokens: 2640,
    costUsd: 0.12,
    costBasis: 'floor',
    provider: 'claude',
    modelLabel: 'Haiku 4.5',
  },
};

const PREVIEW: MemoryPreview = {
  id: 'p',
  range: '30d',
  includeArchived: false,
  since: '2026-11-14T10:00:00.000Z',
  status: 'running',
  startedAt: '2026-12-14T10:00:00.000Z',
  finishedAt: null,
  reading: true,
  waitingOn: null,
  error: null,
  coverage: { chats: 28, read: 12, unreadable: 0, left: 16, exclusions: [] },
  candidateCount: 1,
  candidates: [
    {
      id: 'c',
      target: { kind: 'spark', sparkId: 'j', name: 'Juniper' },
      text: 'Always lead reviews with the highest severity finding',
      alreadySaved: false,
      evidence: [
        {
          conversationId: 'chat-1',
          title: 'Review the parser',
          messageId: 'm',
          quote: 'Always lead reviews with the highest severity finding.',
          at: '2026-12-10T10:00:00.000Z',
        },
      ],
    },
  ],
  dropped: { secret: 1, safety: 2 },
  costUsd: 0.03,
};

function stateOf(facts: Partial<MemoryHistoryState> = {}): MemoryHistoryState {
  return {
    available: true,
    enabled: false,
    provider: 'claude',
    modelLabel: 'Haiku 4.5',
    preview: null,
    ...facts,
  };
}

function fakeServer(start: MemoryHistoryState) {
  let state = start;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace(/^.*\/memory\/history/, '');
    calls.push(`${method} ${path}`);
    const body = init.body ? (JSON.parse(String(init.body)) as { enabled?: boolean }) : {};
    if (path.startsWith('/inventory')) return Response.json(INVENTORY);
    if (path === '/setting') state = { ...state, enabled: body.enabled ?? false };
    if (path === '/preview' && method === 'POST') state = { ...state, preview: PREVIEW };
    if (path === '/preview' && method === 'DELETE') state = { ...state, preview: null };
    if (path === '/preview/stop') {
      state = { ...state, preview: { ...PREVIEW, status: 'stopped', reading: false } };
    }
    return Response.json(state);
  });
  return calls;
}

function show(onOpenChat = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HistoryPreview onOpenChat={onOpenChat} />
    </QueryClientProvider>,
  );
  return onOpenChat;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the past chats preview', () => {
  it('counts nothing and offers nothing until the switch is on', async () => {
    const calls = fakeServer(stateOf());
    show();

    const toggle = await screen.findByRole('switch', { name: 'Learn from past chats' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Start preview' })).toBeNull();
    expect(calls).toEqual(['GET ']);
  });

  it('shows the inventory, exclusions and estimate before anything is read', async () => {
    const calls = fakeServer(stateOf({ enabled: true }));
    show();

    await screen.findByText(/28 chats with 40 messages you typed/);
    expect(screen.getByText('Already read: 6. To read: 22.')).toBeTruthy();
    const left = screen.getByRole('list', { name: 'Left out' });
    expect(within(left).getByText('Terminal sessions')).toBeTruthy();
    const where = screen.getByRole('list', { name: 'Where a preference would go' });
    expect(within(where).getByText('Juniper')).toBeTruthy();
    expect(
      screen.getByText(
        'At least about $0.12 for 4 requests to Haiku 4.5 (about 11,640 tokens of excerpts). The first run usually costs more, because the agent’s own instructions are sent too.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/Spark sends shortened excerpts, with secrets hidden, to/),
    ).toBeTruthy();
    expect(calls.some((call) => call.startsWith('POST'))).toBe(false);

    fireEvent.click(screen.getByRole('radio', { name: 'All history' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include archived chats' }));
    await waitFor(() => expect(calls).toContain('GET /inventory?range=all&archived=true'));
  });

  it('starts, shows progress and examples with what the user typed, then stops', async () => {
    const calls = fakeServer(stateOf({ enabled: true }));
    const onOpenChat = show();

    await screen.findByText(/28 chats with 40 messages you typed/);
    fireEvent.click(screen.getByRole('button', { name: 'Start preview' }));

    await screen.findByText('Reading chats… 12 of 28 chats read.');
    const bar = screen.getByRole('progressbar', { name: 'Chats read' });
    expect(bar.getAttribute('value')).toBe('12');
    expect(
      screen.getByText(
        'Nothing has been saved. These are examples of what Spark could suggest later.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Left out: 1 looked like a secret, 2 would loosen a safety rule.'),
    ).toBeTruthy();
    expect(screen.getByText('Spent so far: $0.03.')).toBeTruthy();
    const typed = screen.getByRole('list', { name: 'What you typed' });
    expect(within(typed).getByText(/highest severity finding\./)).toBeTruthy();
    fireEvent.click(within(typed).getByRole('button', { name: 'Open chat: Review the parser' }));
    expect(onOpenChat).toHaveBeenCalledWith('chat-1');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await screen.findByText('Stopped. 12 of 28 chats read.');
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear preview' }));
    await screen.findByRole('button', { name: 'Start preview' });
    expect(calls).toContain('DELETE /preview');
  });

  it('says why a running preview is waiting', async () => {
    fakeServer(
      stateOf({
        enabled: true,
        preview: { ...PREVIEW, reading: false, waitingOn: 'paused' },
      }),
    );
    show();

    await screen.findByText('Waiting: Spark is paused. 12 of 28 chats read.');
  });
});
