// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withThreadPulls } from './pull-request-model.ts';
import { PullRequestList } from './PullRequestList.tsx';
import { watch } from './watch-fixture.ts';

const PARENT = '0190d7a0-0000-7000-8000-0000000000bb';
const THREAD = '0190d7a0-0000-7000-8000-0000000000cc';

const own = watch();
const fromThread = watch({
  id: '0190d7a0-0000-7000-8000-0000000000ab',
  conversationId: THREAD,
  number: 12,
  title: 'Widget API',
  url: 'https://github.com/acme/widgets/pull/12',
  checks: 'failing',
  thread: { id: THREAD, title: 'Build the API' },
});

function mount(onOpenChat?: (id: string) => void) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <PullRequestList
        conversationId={PARENT}
        watches={withThreadPulls({ watches: [own], threadWatches: [fromThread] })}
        onOpenChat={onOpenChat}
      />
    </QueryClientProvider>,
  );
  const rows = screen.getAllByRole('listitem');
  return {
    ownRow: rows.find((row) => row.dataset.thread === undefined)!,
    subRow: rows.find((row) => row.dataset.thread === THREAD)!,
  };
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('a pull request card’s fold', () => {
  it('keeps the summary visible and hides the detail of a card nobody asked for', () => {
    const { ownRow } = mount();
    const row = within(ownRow);
    expect(row.getByRole('link', { name: /#7 Tidy the notes/ })).toBeTruthy();
    expect(row.getByText('Checks passing')).toBeTruthy();
    const fold = row.getByRole('button', { name: 'Details for pull request #7' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(
      row
        .getByText(/Opened by/)
        .closest('.prl-body')
        ?.hasAttribute('hidden'),
    ).toBe(true);
  });

  it('shows the detail once the card is opened', () => {
    const { ownRow } = mount();
    const row = within(ownRow);
    fireEvent.click(row.getByRole('button', { name: 'Details for pull request #7' }));
    expect(
      row
        .getByRole('button', { name: 'Details for pull request #7' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      row
        .getByText(/Opened by/)
        .closest('.prl-body')
        ?.hasAttribute('hidden'),
    ).toBe(false);
  });
});

describe('the pull request list of a parent chat', () => {
  it('shows a thread’s pull request marked with its thread, read only', () => {
    const { subRow } = mount();
    const row = within(subRow);
    expect(row.getByRole('link', { name: /#12 Widget API/ })).toBeTruthy();
    expect(row.getByText('Checks failing')).toBeTruthy();
    expect(row.getByText('↳ Build the API')).toBeTruthy();
    expect(row.queryByRole('button', { name: /Refresh/ })).toBeNull();
  });

  it('opens the thread from its mark', () => {
    const onOpenChat = vi.fn();
    const { subRow } = mount(onOpenChat);
    fireEvent.click(within(subRow).getByRole('button', { name: 'Open thread Build the API' }));
    expect(onOpenChat).toHaveBeenCalledWith(THREAD);
  });

  it('keeps the chat’s own pull request unmarked with its refresh button', () => {
    const { ownRow } = mount();
    const row = within(ownRow);
    expect(row.queryByText(/↳/)).toBeNull();
    expect(row.getByRole('button', { name: 'Refresh pull request #7' })).toBeTruthy();
  });
});
