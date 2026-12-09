// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFocusedChat } from './use-focused-chat.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function List() {
  const ref = useRef<HTMLUListElement>(null);
  const focused = useFocusedChat(ref);
  return (
    <>
      <output>{focused ?? 'none'}</output>
      <ul ref={ref}>
        <li data-chat="a">
          <button type="button">A</button>
        </li>
      </ul>
      <button type="button">Outside</button>
    </>
  );
}

const flush = () => act(() => Promise.resolve());

describe('the focused chat in the list', () => {
  it('is the chat whose row has focus', () => {
    render(<List />);
    act(() => screen.getByRole('button', { name: 'A' }).focus());
    expect(screen.getByRole('status').textContent).toBe('a');
  });

  it('clears when focus moves to something outside the list', () => {
    render(<List />);
    act(() => screen.getByRole('button', { name: 'A' }).focus());
    act(() => screen.getByRole('button', { name: 'Outside' }).focus());
    expect(screen.getByRole('status').textContent).toBe('none');
  });

  it('clears when focus leaves to the page itself', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    render(<List />);
    act(() => screen.getByRole('button', { name: 'A' }).focus());
    act(() => screen.getByRole('button', { name: 'A' }).blur());
    await flush();
    expect(screen.getByRole('status').textContent).toBe('none');
  });

  it('stays while the whole window is in the background', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    render(<List />);
    act(() => screen.getByRole('button', { name: 'A' }).focus());
    act(() => screen.getByRole('button', { name: 'A' }).blur());
    await flush();
    expect(screen.getByRole('status').textContent).toBe('a');
  });
});
