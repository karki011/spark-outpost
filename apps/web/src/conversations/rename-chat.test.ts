import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { createApi, queryKeys } from '../api/client.ts';
import { renameChat } from './rename-chat.ts';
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
const OTHER: ConversationSummary = {
  ...CHAT,
  id: 'c0000000-0000-4000-8000-000000000002',
  title: 'Other name',
};

afterEach(() => vi.restoreAllMocks());

function cache() {
  const client = new QueryClient();
  client.setQueryData(queryKeys.conversations, [CHAT, OTHER]);
  const shown = (id: string) =>
    client.getQueryData<ConversationSummary[]>(queryKeys.conversations)?.find((c) => c.id === id);
  return { client, shown };
}

const quiet = (save: Promise<void>) => save.catch(() => undefined);

it('sends only the newest of renames that were waiting', async () => {
  const update = vi
    .spyOn(api, 'updateConversation')
    .mockImplementation((id, change) =>
      Promise.resolve({ ...CHAT, id, title: change.title ?? '', titleSource: 'user' }),
    );
  const { client, shown } = cache();
  const saves = ['Second', 'Third', 'Fourth'].map((title) => renameChat(client, CHAT, title));
  await Promise.all(saves);
  expect(update.mock.calls.map(([, change]) => change.title)).toEqual(['Fourth']);
  expect(shown(CHAT.id)?.title).toBe('Fourth');
});

it('goes back to the name the server last accepted when a later rename fails', async () => {
  let accept: (chat: ConversationSummary) => void = () => undefined;
  const update = vi
    .spyOn(api, 'updateConversation')
    .mockImplementationOnce(() => new Promise((resolve) => (accept = resolve)))
    .mockRejectedValueOnce(new Error('offline'));
  const { client, shown } = cache();
  const first = renameChat(client, CHAT, 'Second');
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  const second = quiet(renameChat(client, CHAT, 'Third'));
  expect(shown(CHAT.id)?.title).toBe('Third');
  accept({ ...CHAT, title: 'Second', titleSource: 'user' });
  await first;
  await second;
  expect(update).toHaveBeenCalledTimes(2);
  expect(shown(CHAT.id)?.title).toBe('Second');
  expect(shown(CHAT.id)?.titleSource).toBe('user');
});

it('goes back to the first name when every rename fails', async () => {
  vi.spyOn(api, 'updateConversation').mockRejectedValue(new Error('offline'));
  const { client, shown } = cache();
  await quiet(renameChat(client, CHAT, 'Second'));
  await quiet(renameChat(client, CHAT, 'Third'));
  expect(shown(CHAT.id)?.title).toBe('First name');
  expect(shown(CHAT.id)?.titleSource).toBe('auto');
});

it('keeps each chat to its own names', async () => {
  let accept: (chat: ConversationSummary) => void = () => undefined;
  vi.spyOn(api, 'updateConversation').mockImplementation((id) =>
    id === CHAT.id
      ? new Promise((resolve) => (accept = resolve))
      : Promise.reject(new Error('offline')),
  );
  const { client, shown } = cache();
  const first = renameChat(client, CHAT, 'Second');
  await quiet(renameChat(client, OTHER, 'Renamed other'));
  expect(shown(OTHER.id)?.title).toBe('Other name');
  accept({ ...CHAT, title: 'Second', titleSource: 'user' });
  await first;
  expect(shown(CHAT.id)?.title).toBe('Second');
});

it('reports no failure for a rename a newer one replaced', async () => {
  let fail: (reason: Error) => void = () => undefined;
  const update = vi
    .spyOn(api, 'updateConversation')
    .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
    .mockImplementation((id, change) =>
      Promise.resolve({ ...CHAT, id, title: change.title ?? '', titleSource: 'user' }),
    );
  const { client, shown } = cache();
  const first = renameChat(client, CHAT, 'Second');
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  const second = renameChat(client, CHAT, 'Third');
  fail(new Error('offline'));
  await expect(first).resolves.toBeUndefined();
  await second;
  expect(shown(CHAT.id)?.title).toBe('Third');
});
