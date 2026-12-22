// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEscapeStop } from '../use-escape-stop.ts';
import { ChatFindBar } from './ChatFindBar.tsx';
import type { ChatFind } from './use-chat-find.ts';

afterEach(cleanup);

type Bar = Pick<ChatFind, 'open' | 'text' | 'focusRequest'>;

const listeners = new Set<() => void>();
let shown: Bar;

beforeEach(() => {
  shown = { open: false, text: 'plan', focusRequest: 0 };
});

function patch(change: Partial<Bar>) {
  shown = { ...shown, ...change };
  for (const listener of listeners) listener();
}

const change = (next: Partial<Bar>) => act(() => patch(next));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function Chat({ stop }: { stop: () => void }) {
  const state = useSyncExternalStore(subscribe, () => shown);
  useEscapeStop(true, stop);
  const find: ChatFind = {
    ...state,
    finding: state.open,
    found: { active: 1, matches: 2 },
    searching: false,
    setText: (text) => patch({ text }),
    step: () => undefined,
    close: () => patch({ open: false }),
  };
  return (
    <div className="main">
      <button type="button">Chat actions</button>
      <ChatFindBar find={find} />
      <div className="composer">
        <textarea aria-label="Message" />
      </div>
    </div>
  );
}

const bar = () => screen.queryByRole('search', { name: 'Find in chat' });
const input = () => screen.getByRole('searchbox', { name: 'Find in chat' });
const action = () => screen.getByRole('button', { name: 'Chat actions' });
const message = () => screen.getByRole('textbox', { name: 'Message' });
const escape = (target: Element) => fireEvent.keyDown(target, { key: 'Escape' });

describe('ChatFindBar', () => {
  it('returns focus to where it was and leaves the running turn alone', () => {
    const stop = vi.fn();
    render(<Chat stop={stop} />);
    expect(bar()).toBeNull();
    action().focus();
    change({ open: true, focusRequest: 1 });
    expect(document.activeElement).toBe(input());
    change({ focusRequest: 2 });
    escape(input());
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(action());
    expect(stop).not.toHaveBeenCalled();
  });

  it('opens for a selection without taking focus, also after an earlier find', () => {
    render(<Chat stop={() => undefined} />);
    change({ open: true, focusRequest: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Close find' }));
    message().focus();
    change({ open: true });
    expect(bar()).not.toBeNull();
    expect(document.activeElement).toBe(message());
    change({ focusRequest: 2 });
    expect(document.activeElement).toBe(input());
  });

  it('goes to the message box when no earlier place is known', () => {
    render(<Chat stop={() => undefined} />);
    change({ open: true });
    act(() => input().focus());
    escape(input());
    expect(document.activeElement).toBe(message());
  });

  it('leaves focus alone when it is already outside the bar', () => {
    render(<Chat stop={() => undefined} />);
    message().focus();
    change({ open: true, focusRequest: 1 });
    action().focus();
    fireEvent.click(screen.getByRole('button', { name: 'Close find' }));
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(action());
  });
});
