// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PendingSend } from './send-state.ts';
import {
  ShownSendsContext,
  useContinuedEntrance,
  useShownSends,
  REMEMBERED_SENDS,
  type ShownSends,
} from './shown-sends.ts';

const pending = (id: string): PendingSend => ({
  message: { id, content: 'Hello', attachments: [] },
  phase: 'starting',
  error: null,
  submittedAt: 0,
});

function view(shown: ShownSends = new Map()) {
  return ({ children }: { children: ReactNode }) => (
    <ShownSendsContext value={shown}>{children}</ShownSendsContext>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('carries the entrance on from when the pending message first appeared', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
  const wrapper = view();
  const sends = renderHook((rows: PendingSend[]) => useShownSends(rows, []), {
    initialProps: [pending('m1')],
    wrapper,
  });
  clock.mockReturnValue(1_030);
  sends.rerender([pending('m1')]);
  const saved = renderHook(() => useContinuedEntrance('m1'), { wrapper });
  expect(saved.result.current).toEqual({ animationDelay: '-30ms' });
  clock.mockReturnValue(9_000);
  saved.rerender();
  expect(saved.result.current).toEqual({ animationDelay: '-30ms' });
});

it('leaves the entrance alone for a message this view never showed as pending', () => {
  const saved = renderHook(() => useContinuedEntrance('other'), { wrapper: view() });
  expect(saved.result.current).toBeUndefined();
});

it('does not fade a message from another device in again when its turn comes back', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
  const wrapper = view();
  const first = renderHook(() => useContinuedEntrance('phone'), { wrapper });
  expect(first.result.current).toBeUndefined();
  first.unmount();
  clock.mockReturnValue(6_000);
  const again = renderHook(() => useContinuedEntrance('phone'), { wrapper });
  expect(again.result.current).toEqual({ animationDelay: '-5000ms' });
});

it('forgets discarded sends after a long burst, never one pending or in the chat', () => {
  const shown: ShownSends = new Map();
  const slow = pending('slow');
  const inChat = [{ id: 'm0' }, { id: 'm1' }];
  const sends = renderHook((rows: PendingSend[]) => useShownSends(rows, inChat), {
    initialProps: [slow],
    wrapper: view(shown),
  });
  for (let index = 0; index < REMEMBERED_SENDS * 3; index += 1) {
    sends.rerender([slow, pending(`m${index}`)]);
    expect(shown.size).toBeLessThanOrEqual(REMEMBERED_SENDS);
  }
  expect([...shown.keys()].slice(0, 3)).toEqual(['slow', 'm0', 'm1']);
  expect(shown.has('m2')).toBe(false);
});
