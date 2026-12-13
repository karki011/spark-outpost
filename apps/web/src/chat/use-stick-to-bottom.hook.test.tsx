// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStickToBottom } from './use-stick-to-bottom.ts';

let resize: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Transcript() {
  const { scrollerRef } = useStickToBottom();
  return <div ref={scrollerRef} data-testid="scroller" />;
}

function grow(scroller: HTMLElement, height: number) {
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: height });
  act(() => resize());
}

describe('useStickToBottom', () => {
  it('holds the view still while a pointer is pressed in it, then catches up after the click', () => {
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    expect(scroller.scrollTop).toBe(1000);

    scroller.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    grow(scroller, 1090);
    expect(scroller.scrollTop).toBe(1000);

    window.dispatchEvent(new Event('pointerup'));
    expect(scroller.scrollTop).toBe(1000);
    act(() => vi.runAllTimers());
    expect(scroller.scrollTop).toBe(1090);
  });

  it('drops a pending catch-up when the transcript goes away', () => {
    const { getByTestId, unmount } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    scroller.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    grow(scroller, 1090);
    window.dispatchEvent(new Event('pointerup'));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
