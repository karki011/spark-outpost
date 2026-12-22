// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PendingSend } from './send-state.ts';
import {
  ShownSendsContext,
  useContinuedEntrance,
  useShownSends,
  type ShownSends,
} from './shown-sends.ts';

const pending = (id: string): PendingSend => ({
  message: { id, content: 'Hello', attachments: [] },
  phase: 'starting',
  error: null,
  submittedAt: 0,
});

function view() {
  const shown: ShownSends = new Map();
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
  const sends = renderHook((rows: PendingSend[]) => useShownSends(rows), {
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
