// @vitest-environment jsdom
import { useEffect } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { useChatSplit } from '../chat/split/use-chat-split.ts';
import { firstListedChat, useActiveChat } from './use-active-chat.ts';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const chats = [{ id: 'recent', archivedAt: null }] as ConversationSummary[];

function useStartup(notification: string | null) {
  const split = useChatSplit(chats);
  const show = split.show;
  useEffect(() => {
    if (notification) show(notification);
  }, [notification, show]);
  return useActiveChat(split, chats, 'draft');
}

it('keeps a notification selection made as the first page loads', () => {
  const { result } = renderHook(() => useStartup('notification'));
  expect(result.current).toBe('notification');
});

it('opens the first listed chat until a notification arrives', () => {
  const { result, rerender } = renderHook((id: string | null) => useStartup(id), {
    initialProps: null as string | null,
  });
  expect(result.current).toBe('recent');
  rerender('notification');
  expect(result.current).toBe('notification');
});

it('starts on the camp conversation, not on a newer thread of it', () => {
  const listed = [
    {
      id: 'thread',
      archivedAt: null,
      pinnedAt: null,
      parent: { id: 'camp', title: 'Camp' },
      thread: { position: 0, status: 'working' },
    },
    { id: 'camp', archivedAt: null },
  ] as ConversationSummary[];
  expect(firstListedChat(listed)).toBe('camp');
  expect(firstListedChat(listed.slice(0, 1))).toBe('thread');
});
