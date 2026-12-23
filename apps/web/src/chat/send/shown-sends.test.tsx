// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PendingSend } from './send-state.ts';
import {
  ShownSendsContext,
  useContinuedEntrance,
  useShownSends,
  newShownSends,
} from './shown-sends.ts';

const pending = (id: string): PendingSend => ({
  message: { id, content: 'Hello', attachments: [] },
  phase: 'starting',
  error: null,
  submittedAt: 0,
});

const sent = (id: string, createdAt = new Date().toISOString()) => ({ id, createdAt });

function view(shown = newShownSends()) {
  return ({ children }: { children: ReactNode }) => (
    <ShownSendsContext value={shown}>{children}</ShownSendsContext>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('carries the entrance on from when the pending message first appeared', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
  const wrapper = view();
  const sends = renderHook((rows: PendingSend[]) => useShownSends(rows), {
    initialProps: [pending('m1')],
    wrapper,
  });
  clock.mockReturnValue(1_030);
  sends.rerender([pending('m1')]);
  const saved = renderHook(() => useContinuedEntrance(sent('m1')), { wrapper });
  expect(saved.result.current).toEqual({ animationDelay: '-30ms' });
  clock.mockReturnValue(9_000);
  saved.rerender();
  expect(saved.result.current).toEqual({ animationDelay: '-30ms' });
});

it('leaves the entrance alone for a message this view never showed as pending', () => {
  const saved = renderHook(() => useContinuedEntrance(sent('other')), { wrapper: view() });
  expect(saved.result.current).toBeUndefined();
});

it('forgets the sends of a long burst, and does not fade their messages in again', () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  const shown = newShownSends();
  const wrapper = view(shown);
  const slow = pending('slow');
  const sends = renderHook((rows: PendingSend[]) => useShownSends(rows), {
    initialProps: [slow],
    wrapper,
  });
  const first = new Date().toISOString();
  for (let index = 0; index < 50; index += 1) {
    sends.rerender([slow, pending(`m${index}`)]);
    vi.advanceTimersByTime(300);
  }
  expect(shown.times.size).toBeLessThan(8);
  expect(shown.times.has('slow')).toBe(true);
  expect(shown.times.has('m0')).toBe(false);

  const again = renderHook(() => useContinuedEntrance(sent('m0', first)), { wrapper });
  expect(again.result.current).toEqual({ animationDelay: '-250ms' });
});

it('still fades in a message from before this view was opened', () => {
  const wrapper = view();
  const old = renderHook(() => useContinuedEntrance(sent('old', '2026-01-01T00:00:00.000Z')), {
    wrapper,
  });
  expect(old.result.current).toBeUndefined();
});
