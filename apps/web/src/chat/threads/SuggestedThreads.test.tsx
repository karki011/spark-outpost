// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThreadReport, ThreadSuggestion } from '@spark-outpost/contracts';
import { ReportBlock } from './ReportBlock.tsx';
import { SuggestionCard } from './SuggestedThreads.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CAMP = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';
const REFUND = '33333333-3333-4333-8333-333333333333';
const DOCS = '44444444-4444-4444-8444-444444444444';

const REPORT: ThreadReport = {
  status: 'ready_for_review',
  reason: null,
  result: null,
  changed: 'Orders endpoint.',
  risks: 'None',
  blockers: 'None',
  said: '',
  suggested: [
    { title: 'Refund endpoint', line: 'Add POST /refunds.' },
    { title: 'Docs', line: 'Describe totals.' },
  ],
  branch: 'spark/orders',
  committed: true,
  pushed: false,
  pullRequest: null,
};

const open: ThreadSuggestion = {
  id: REFUND,
  title: 'Refund endpoint',
  line: 'Add POST /refunds.',
  startedAt: null,
  startedBy: null,
  thread: null,
};

const started: ThreadSuggestion = {
  id: DOCS,
  title: 'Docs',
  line: 'Describe totals.',
  startedAt: '2026-12-11T10:00:00.000Z',
  startedBy: 'agent',
  thread: { id: THREAD, title: 'Docs' },
};

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe('suggested threads', () => {
  it('unfold the report in the camp conversation and offer Start thread on each open piece', () => {
    wrap(
      <ReportBlock
        from={{ id: THREAD, title: 'Orders API' }}
        report={REPORT}
        suggestions={[open, started]}
        campChatId={CAMP}
        onOpenChat={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: 'Report' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(screen.getByRole('list', { name: 'Suggested threads' }).textContent).toContain(
      'Add POST /refunds.',
    );
    expect(screen.getByRole('button', { name: 'Start thread: Refund endpoint' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start thread: Docs' })).toBeNull();
    expect(screen.getByText(/Started by the camp conversation/)).toBeTruthy();
  });

  it('starts a piece once and shows why one did not start', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({
        suggestion: open,
        already: false,
        notStarted: '“Refund endpoint” was already started from its suggestion.',
      }),
    );
    vi.stubGlobal('fetch', fetch);
    wrap(
      <SuggestionCard
        from={{ id: THREAD, title: 'Checkout copy' }}
        suggestions={[open]}
        campChatId={CAMP}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start thread: Refund endpoint' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(String(fetch.mock.calls[0]?.[0])).toContain(
      `/conversations/${CAMP}/thread-suggestions/${REFUND}/start`,
    );
  });

  it('shows the pieces without Start thread where the chat is not the camp conversation', () => {
    wrap(
      <SuggestionCard
        from={{ id: THREAD, title: 'Checkout copy' }}
        suggestions={[open]}
        campChatId={null}
      />,
    );
    expect(screen.queryByRole('button', { name: /Start thread/ })).toBeNull();
    expect(screen.getByText('Not started')).toBeTruthy();
  });

  it('shows code in a suggestion line as code, not backticks', () => {
    const { container } = wrap(
      <SuggestionCard
        from={{ id: THREAD, title: 'Checkout copy' }}
        suggestions={[{ ...open, line: 'Add `POST /refunds` to the API.' }]}
        campChatId={null}
      />,
    );
    expect(container.querySelector('code')?.textContent).toBe('POST /refunds');
    expect(container.textContent).not.toContain('`');
  });
});
