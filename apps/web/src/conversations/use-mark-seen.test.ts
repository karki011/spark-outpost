import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { AttentionItem, AttentionList, ConversationSummary } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { attentionKey } from '../attention/attention-api.ts';
import { unseenSince } from './chat-blob.ts';
import { showSeen, unreadSince } from './use-mark-seen.ts';

const CHAT = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000003';
const FINISHED = '2026-10-15T11:00:00.000Z';
const AHEAD = '2999-01-01T00:00:00.000Z';

function chat(id: string, finishedAt: string): ConversationSummary {
  return {
    id,
    title: 'Chat',
    updatedAt: finishedAt,
    projectIds: [],
    latestRun: {
      id: '00000000-0000-4000-8000-000000000002',
      status: 'succeeded',
      error: null,
      step: null,
      provider: null,
      progress: null,
      needsYou: null,
      finishedAt,
    } as ConversationSummary['latestRun'],
    archivedAt: null,
    pinnedAt: null,
    pinnedOrder: null,
    projectOrder: null,
    unread: true,
    needsInput: false,
    attention: null,
    titleSource: 'message',
    category: null,
    seenAt: null,
  };
}

function item(conversationId: string, at: string): AttentionItem {
  return {
    key: `run-done:${conversationId}`,
    kind: 'run-done',
    blocking: false,
    conversationId,
    detail: null,
    at,
    readAt: null,
    setAsideAt: null,
    dismissedAt: null,
    schedule: null,
  };
}

function seeded(finishedAt: string): QueryClient {
  const client = new QueryClient();
  client.setQueryData(queryKeys.conversations, [chat(CHAT, finishedAt), chat(OTHER, finishedAt)]);
  client.setQueryData(attentionKey, { items: [item(CHAT, finishedAt), item(OTHER, finishedAt)] });
  return client;
}

function shown(client: QueryClient) {
  const chats = client.getQueryData<ConversationSummary[]>(queryKeys.conversations) ?? [];
  const items = client.getQueryData<AttentionList>(attentionKey)?.items ?? [];
  return {
    mine: unreadSince(
      chats.find((each) => each.id === CHAT),
      items,
    ),
    other: unreadSince(
      chats.find((each) => each.id === OTHER),
      items,
    ),
    chats,
  };
}

describe('showSeen', () => {
  it('shows the chat on screen as read at once and leaves other chats unread', () => {
    const client = seeded(FINISHED);
    showSeen(client, CHAT, FINISHED);
    const { mine, other, chats } = shown(client);
    expect(mine).toBeNull();
    expect(other).toBe(FINISHED);
    expect(chats[0]?.unread).toBe(false);
    expect(chats[1]?.unread).toBe(true);
  });

  it('shows it as read when this device’s clock is behind the finish time', () => {
    const client = seeded(AHEAD);
    showSeen(client, CHAT, AHEAD);
    const { mine, chats } = shown(client);
    expect(mine).toBeNull();
    expect(unseenSince(chats[0]!)).toBeNull();
  });
});
