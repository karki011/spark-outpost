// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import type { Run } from '@spark-outpost/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkingLine } from './TurnParts.tsx';
import { STARTING_HOLD_MS, type LeadStep } from './live-label.ts';

const NOW = Date.parse('2026-12-25T10:00:00Z');
const run = {
  id: 'run',
  status: 'running',
  createdAt: new Date(NOW).toISOString(),
  startedAt: null,
  usage: null,
} as Run;
const starting: LeadStep = { label: 'Starting', since: null, before: 'prompt' };
const waiting: LeadStep = { label: 'Waiting for Claude', since: NOW + 100, before: 'reply' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function main(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('.turn-working-main')!;
}

it('holds Starting back for a moment, then shows it with the Scout mark', () => {
  const { container } = render(<WorkingLine run={run} step={starting} />);
  expect(main(container).hasAttribute('data-held')).toBe(true);
  act(() => void vi.advanceTimersByTime(STARTING_HOLD_MS - 1));
  expect(main(container).hasAttribute('data-held')).toBe(true);
  act(() => void vi.advanceTimersByTime(1));
  expect(main(container).hasAttribute('data-held')).toBe(false);
  expect(container.querySelector('.turn-working-now')!.textContent).toBe('Starting');
  expect(container.querySelector('.activity-scout')).not.toBeNull();
});

it('shows the wait for the agent at once when a live session takes the prompt inside the hold', () => {
  const { container, rerender } = render(<WorkingLine run={run} step={starting} />);
  act(() => void vi.advanceTimersByTime(100));
  rerender(<WorkingLine run={run} step={waiting} />);
  expect(main(container).hasAttribute('data-held')).toBe(false);
  expect(container.querySelector('.turn-working-now')!.textContent).toBe('Waiting for Claude · 0s');
  act(() => void vi.advanceTimersByTime(4_000));
  expect(container.querySelector('.turn-working-now')!.textContent).toBe('Waiting for Claude · 4s');
  expect(container.querySelector('.turn-working-turn')!.textContent).toBe('');
});

it('never holds another label back', () => {
  const { container } = render(<WorkingLine run={run} step={{ label: 'Thinking', since: null }} />);
  expect(main(container).hasAttribute('data-held')).toBe(false);
});
