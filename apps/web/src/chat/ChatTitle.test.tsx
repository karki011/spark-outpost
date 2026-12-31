// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { createApi, queryKeys } from '../api/client.ts';
import { ChatTitle } from './ChatTitle.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);

const CHAT: ConversationSummary = {
  id: 'c0000000-0000-4000-8000-000000000001',
  title: 'First name',
  updatedAt: '2026-12-01T10:00:00.000Z',
  projectIds: [],
  latestRun: null,
  archivedAt: null,
  pinnedAt: null,
  pinnedOrder: null,
  projectOrder: null,
  unread: false,
  needsInput: false,
  attention: null,
  titleSource: 'auto',
  category: null,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(chat: ConversationSummary, draft = false) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.conversations, [chat]);
  const tree = (shown: ConversationSummary) => (
    <QueryClientProvider client={client}>
      <ChatTitle chat={shown} heading={shown.title} draft={draft} />
    </QueryClientProvider>
  );
  const view = render(tree(chat));
  const cached = () =>
    client.getQueryData<ConversationSummary[]>(queryKeys.conversations)?.[0] ?? chat;
  return { cached, sync: () => view.rerender(tree(cached())) };
}

function renameTo(title: string) {
  fireEvent.doubleClick(screen.getByRole('heading', { level: 1 }));
  const field = screen.getByRole('textbox', { name: 'Chat name' });
  fireEvent.change(field, { target: { value: title } });
  fireEvent.keyDown(field, { key: 'Enter' });
}

it('saves a rename as the user’s and puts the old name back when it fails', async () => {
  const update = vi.spyOn(api, 'updateConversation').mockRejectedValue(new Error('offline'));
  const view = show(CHAT);
  renameTo('Second');
  expect(view.cached().title).toBe('Second');
  expect(view.cached().titleSource).toBe('user');
  await waitFor(() => expect(view.cached().title).toBe('First name'));
  expect(update).toHaveBeenCalledWith(CHAT.id, { title: 'Second' });
});

it('offers no rename for an unsent draft or an archived chat', () => {
  show(CHAT, true);
  fireEvent.doubleClick(screen.getByRole('heading', { level: 1 }));
  expect(screen.queryByRole('textbox')).toBeNull();
  cleanup();
  show({ ...CHAT, archivedAt: '2026-12-02T10:00:00.000Z' });
  fireEvent.doubleClick(screen.getByRole('heading', { level: 1 }));
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('closes the field when another chat is shown', () => {
  const client = new QueryClient();
  const tree = (chat: ConversationSummary) => (
    <QueryClientProvider client={client}>
      <ChatTitle chat={chat} heading={chat.title} draft={false} />
    </QueryClientProvider>
  );
  const view = render(tree(CHAT));
  fireEvent.doubleClick(screen.getByRole('heading', { level: 1 }));
  expect(screen.getByRole('textbox')).toBeTruthy();
  view.rerender(tree({ ...CHAT, id: 'c0000000-0000-4000-8000-000000000002', title: 'Other' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Other');
});
