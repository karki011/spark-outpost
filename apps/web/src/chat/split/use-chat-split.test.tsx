// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_LIST_PAGE, type ConversationSummary } from '@spark-outpost/contracts';
import { api } from '../../api/client.ts';
import { useChatSplit } from './use-chat-split.ts';

const summary = (id: string) => ({ id, title: id, archivedAt: null }) as ConversationSummary;
const save = (value: unknown) =>
  localStorage.setItem('spark-outpost.chat-split', JSON.stringify(value));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useChatSplit', () => {
  it('keeps a chat the user picked before the chat list loaded', () => {
    save({ primary: 'saved', ratio: 0.5 });
    const { result, rerender } = renderHook(({ chats }) => useChatSplit(chats), {
      initialProps: { chats: undefined as ConversationSummary[] | undefined },
    });
    act(() => result.current.show('draft'));
    rerender({ chats: [summary('other')] });
    expect(result.current.primary).toBe('draft');
  });

  it('still drops a deleted saved chat beside the one the user picked while loading', () => {
    save({ primary: 'a', secondary: 'b', focus: 'primary', ratio: 0.5 });
    const { result, rerender } = renderHook(({ chats }) => useChatSplit(chats), {
      initialProps: { chats: undefined as ConversationSummary[] | undefined },
    });
    act(() => result.current.show('draft'));
    rerender({ chats: [summary('other')] });
    expect(result.current.primary).toBe('draft');
    expect(result.current.secondary).toBeNull();
  });

  it('keeps the chat the user kept by closing the other pane before the chat list loaded', () => {
    save({ primary: 'a', secondary: 'b', focus: 'primary', ratio: 0.5 });
    const { result, rerender } = renderHook(({ chats }) => useChatSplit(chats), {
      initialProps: { chats: undefined as ConversationSummary[] | undefined },
    });
    act(() => result.current.close('primary'));
    rerender({ chats: [summary('other')] });
    expect(result.current.primary).toBe('b');
    expect(result.current.secondary).toBeNull();
  });

  it('drops a saved chat missing from a full first page once the server says it is gone', async () => {
    save({ primary: 'deleted', ratio: 0.5 });
    const gone = vi.spyOn(api, 'conversationGone').mockResolvedValue(true);
    const page = Array.from({ length: CHAT_LIST_PAGE }, (_, index) => summary(`chat-${index}`));
    const { result } = renderHook(() => useChatSplit(page));
    expect(gone).toHaveBeenCalledWith('deleted');
    await waitFor(() => expect(result.current.primary).toBeNull());
  });

  it('keeps a saved chat on a later page', async () => {
    save({ primary: 'later', ratio: 0.5 });
    const gone = vi.spyOn(api, 'conversationGone').mockResolvedValue(false);
    const page = Array.from({ length: CHAT_LIST_PAGE }, (_, index) => summary(`chat-${index}`));
    const { result } = renderHook(() => useChatSplit(page));
    await waitFor(() => expect(gone).toHaveBeenCalledWith('later'));
    expect(result.current.primary).toBe('later');
  });
});
