// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OpenThreadContext,
  OpenThreadIdsContext,
  useOpenThread,
  useThreadOnScreen,
} from './open-thread.ts';

afterEach(cleanup);

function setup(parentId: string | null, inPanes = true) {
  const openThread = vi.fn();
  const onOpenChat = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OpenThreadContext value={inPanes ? openThread : null}>{children}</OpenThreadContext>
  );
  const { result } = renderHook(() => useOpenThread(parentId, onOpenChat), { wrapper });
  result.current('thread');
  return { openThread, onOpenChat };
}

describe('useOpenThread', () => {
  it('opens the thread beside its camp conversation', () => {
    const { openThread, onOpenChat } = setup('camp');
    expect(openThread).toHaveBeenCalledExactlyOnceWith('thread', 'camp');
    expect(onOpenChat).not.toHaveBeenCalled();
  });

  it('opens it as a chat when its camp conversation is gone or there are no panes', () => {
    for (const { openThread, onOpenChat } of [setup(null), setup('camp', false)]) {
      expect(onOpenChat).toHaveBeenCalledExactlyOnceWith('thread');
      expect(openThread).not.toHaveBeenCalled();
    }
  });
});

describe('useThreadOnScreen', () => {
  it('knows the chats on screen', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <OpenThreadIdsContext value={['camp', 'thread']}>{children}</OpenThreadIdsContext>
    );
    const shown = (id: string) =>
      renderHook(() => useThreadOnScreen(id), { wrapper }).result.current;
    expect(shown('thread')).toBe(true);
    expect(shown('other')).toBe(false);
  });
});
