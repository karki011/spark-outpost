// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStickToBottom } from './use-stick-to-bottom.ts';

let resize: () => void = () => undefined;
let latest: ReturnType<typeof useStickToBottom>;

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
  const stick = useStickToBottom();
  const { scrollerRef } = stick;
  useEffect(() => {
    latest = stick;
  });
  return <div ref={scrollerRef} data-testid="scroller" />;
}

function grow(scroller: HTMLElement, height: number) {
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: height });
  act(() => resize());
}

function pointer(type: string, pointerId: number): Event {
  return Object.assign(new Event(type, { bubbles: true }), { pointerId });
}

describe('useStickToBottom', () => {
  it('holds the view still while a pointer is pressed in it, then catches up after the click', () => {
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    expect(scroller.scrollTop).toBe(1000);

    scroller.dispatchEvent(pointer('pointerdown', 1));
    grow(scroller, 1090);
    expect(scroller.scrollTop).toBe(1000);

    window.dispatchEvent(pointer('pointerup', 1));
    expect(scroller.scrollTop).toBe(1000);
    act(() => vi.runAllTimers());
    expect(scroller.scrollTop).toBe(1090);
  });

  it('keeps holding until every pointer pressed in the transcript is released', () => {
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    scroller.dispatchEvent(pointer('pointerdown', 1));
    scroller.dispatchEvent(pointer('pointerdown', 2));
    grow(scroller, 1090);
    window.dispatchEvent(pointer('pointerup', 2));
    window.dispatchEvent(pointer('pointerup', 9));
    act(() => vi.runAllTimers());
    expect(scroller.scrollTop).toBe(1000);
    window.dispatchEvent(pointer('pointercancel', 1));
    act(() => vi.runAllTimers());
    expect(scroller.scrollTop).toBe(1090);
  });

  it('drops a pending catch-up when the transcript goes away', () => {
    const { getByTestId, unmount } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    scroller.dispatchEvent(pointer('pointerdown', 1));
    grow(scroller, 1090);
    window.dispatchEvent(pointer('pointerup', 1));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  function scrollTo(scroller: HTMLElement, top: number) {
    scroller.scrollTop = top;
    act(() => {
      scroller.dispatchEvent(new Event('scroll'));
    });
  }

  it('stays put on a match near the bottom while held, and follows again once let go', () => {
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    act(() => {
      latest.hold(true);
      latest.release();
    });
    scrollTo(scroller, 960);
    grow(scroller, 1030);
    expect(scroller.scrollTop).toBe(960);
    expect(latest.away).toBe(true);

    act(() => latest.hold(false));
    expect(latest.away).toBe(false);
    grow(scroller, 1090);
    expect(scroller.scrollTop).toBe(1090);
  });

  it('does not follow after the hold ends far from the bottom', () => {
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    act(() => {
      latest.hold(true);
      latest.release();
    });
    scrollTo(scroller, 100);
    act(() => latest.hold(false));
    grow(scroller, 1090);
    expect(scroller.scrollTop).toBe(100);
  });

  it.each(['follow', 'jumpToLatest'] as const)('%s ends the hold', (name) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { getByTestId } = render(<Transcript />);
    const scroller = getByTestId('scroller');
    grow(scroller, 1000);
    act(() => {
      latest.hold(true);
      latest.release();
      latest[name]();
    });
    grow(scroller, 1090);
    expect(scroller.scrollTop).toBe(1090);
    scrollTo(scroller, 200);
    scrollTo(scroller, 1080);
    grow(scroller, 1200);
    expect(scroller.scrollTop).toBe(1200);
  });
});
