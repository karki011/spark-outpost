// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withSubChatPulls } from './pull-request-model.ts';
import { PullRequestList } from './PullRequestList.tsx';
import { watch } from './watch-fixture.ts';

const PARENT = '0190d7a0-0000-7000-8000-0000000000bb';
const SUB_CHAT = '0190d7a0-0000-7000-8000-0000000000cc';

const own = watch();
const fromSubChat = watch({
  id: '0190d7a0-0000-7000-8000-0000000000ab',
  conversationId: SUB_CHAT,
  number: 12,
  title: 'Widget API',
  url: 'https://github.com/acme/widgets/pull/12',
  checks: 'failing',
  subChat: { id: SUB_CHAT, title: 'Build the API' },
});

function mount(onOpenChat?: (id: string) => void) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <PullRequestList
        conversationId={PARENT}
        watches={withSubChatPulls({ watches: [own], subChatWatches: [fromSubChat] })}
        onOpenChat={onOpenChat}
      />
    </QueryClientProvider>,
  );
  const rows = screen.getAllByRole('listitem');
  return {
    ownRow: rows.find((row) => row.dataset.subChat === undefined)!,
    subRow: rows.find((row) => row.dataset.subChat === SUB_CHAT)!,
  };
}

afterEach(cleanup);

describe('the pull request list of a parent chat', () => {
  it('shows a sub-chat’s pull request marked with its sub-chat, read only', () => {
    const { subRow } = mount();
    const row = within(subRow);
    expect(row.getByRole('link', { name: /#12 Widget API/ })).toBeTruthy();
    expect(row.getByText('Checks failing')).toBeTruthy();
    expect(row.getByText('↳ Build the API')).toBeTruthy();
    expect(row.queryByRole('button', { name: /Refresh/ })).toBeNull();
  });

  it('opens the sub-chat from its mark', () => {
    const onOpenChat = vi.fn();
    const { subRow } = mount(onOpenChat);
    fireEvent.click(within(subRow).getByRole('button', { name: 'Open sub-chat Build the API' }));
    expect(onOpenChat).toHaveBeenCalledWith(SUB_CHAT);
  });

  it('keeps the chat’s own pull request unmarked with its refresh button', () => {
    const { ownRow } = mount();
    const row = within(ownRow);
    expect(row.queryByText(/↳/)).toBeNull();
    expect(row.getByRole('button', { name: 'Refresh pull request #7' })).toBeTruthy();
  });
});
