import type { QueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { apiOf } from '../api/client.ts';
import { patchSummaries } from './chat-summary-cache.ts';

type Named = Pick<ConversationSummary, 'title' | 'titleSource'>;

interface Renames {
  queue: Promise<unknown>;
  latest: number;
  waiting: number;
  saved: Named;
}

const renamesByPlace = new WeakMap<QueryClient, Map<string, Renames>>();

const named = (chat: Named): Named => ({ title: chat.title, titleSource: chat.titleSource });

export function renameChat(
  client: QueryClient,
  chat: ConversationSummary,
  title: string,
): Promise<void> {
  const id = chat.id;
  const api = apiOf(client);
  const renames = renamesByPlace.get(client) ?? new Map<string, Renames>();
  renamesByPlace.set(client, renames);
  const state = renames.get(id) ?? {
    queue: Promise.resolve(),
    latest: 0,
    waiting: 0,
    saved: named(chat),
  };
  renames.set(id, state);
  const save = ++state.latest;
  state.waiting += 1;
  patchSummaries(client, id, { title, titleSource: 'user' });
  const sent = state.queue.then(async () => {
    if (save !== state.latest) return;
    try {
      const summary = await api.updateConversation(id, { title });
      state.saved = named(summary);
      if (save === state.latest) patchSummaries(client, id, summary);
    } catch (error) {
      if (save !== state.latest) return;
      patchSummaries(client, id, state.saved);
      throw error;
    }
  });
  state.queue = sent
    .catch(() => undefined)
    .finally(() => {
      state.waiting -= 1;
      if (state.waiting === 0) renames.delete(id);
    });
  return sent;
}
