// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ShownPlan } from '../usage/plan-usage.ts';
import { PlanRing } from './PlanRing.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([0, 1000])('releases the profile tooltip when usage arrives after %i ms', (delay) => {
  vi.useFakeTimers();
  const now = new Date();
  const profile = (readings: ShownPlan[]) => (
    <PlanRing name="Sam" open={vi.fn()} readings={readings} now={now}>
      Sam
    </PlanRing>
  );
  const view = render(profile([]));
  fireEvent.pointerOver(screen.getByRole('button'), { pointerType: 'mouse' });
  act(() => {
    vi.advanceTimersByTime(delay);
  });
  expect(Boolean(screen.queryByRole('tooltip'))).toBe(delay > 0);
  view.rerender(
    profile([
      {
        provider: 'claude',
        asOf: now,
        extraUsage: null,
        windows: [
          {
            window: 'five_hour',
            usedPercent: 42,
            limited: false,
            observedAt: now.toISOString(),
            resetsAt: new Date(now.getTime() + 3600000).toISOString(),
          },
        ],
      },
    ]),
  );
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.queryByRole('tooltip')).toBeNull();
  const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  act(() => {
    window.dispatchEvent(escape);
  });
  expect(escape.defaultPrevented).toBe(false);
});

it('cancels a pending rail tooltip without consuming Escape', () => {
  vi.useFakeTimers();
  render(
    <PlanRing name="Sam" open={vi.fn()} readings={[]} now={new Date()}>
      Sam
    </PlanRing>,
  );
  fireEvent.pointerOver(screen.getByRole('button'), { pointerType: 'mouse' });
  expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.queryByRole('tooltip')).toBeNull();
});
