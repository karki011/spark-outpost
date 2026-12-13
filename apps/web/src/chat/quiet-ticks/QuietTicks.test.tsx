// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuietTick, Run } from '@spark-outpost/contracts';
import { QuietTicks } from './QuietTicks.tsx';

vi.mock('../../desktop/hour-cycle.ts', () => ({ hourCycle: () => 'h23' }));

afterEach(cleanup);

const TICK: QuietTick = { workflowId: 'watch-reviews', workflowName: 'Watch reviews' };

function tick(id: string, minute: number): Run {
  const at = new Date(2026, 11, 11, 14, minute).toISOString();
  return { id, status: 'succeeded', createdAt: at, finishedAt: at, quietTick: TICK } as Run;
}

const RUNS = [tick('t1', 0), tick('t2', 15), tick('t3', 30)];

function show(runs: readonly Run[] = RUNS) {
  return render(
    <QuietTicks
      tick={TICK}
      runs={runs}
      render={(run) => (
        <p key={run.id} data-testid={`tick-${run.id}`}>
          Tick {run.id}
        </p>
      )}
    />,
  );
}

describe('folded quiet ticks', () => {
  it('shows one line naming the workflow, the count and the last time, folded', () => {
    show();
    const toggle = screen.getByRole('button', {
      name: 'Watch reviews checked 3 times, found nothing · last at 14:30',
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const body = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(body?.hidden).toBe(true);
    expect(body?.contains(screen.getByTestId('tick-t1'))).toBe(true);
  });

  it('opens to show every tick and folds again', () => {
    show();
    const toggle = screen.getByRole('button', { name: /checked/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(body.hidden).toBe(false);
    expect(['t1', 't2', 't3'].map((id) => body.contains(screen.getByTestId(`tick-${id}`)))).toEqual(
      [true, true, true],
    );
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
  });

  it('lists each tick by its time, with its turn behind its own toggle', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /checked/ }));
    const rows = screen.getAllByRole('button', { name: /^Found nothing at/ });
    expect(rows.map((row) => row.textContent)).toEqual([
      'Found nothing at 14:00',
      'Found nothing at 14:15',
      'Found nothing at 14:30',
    ]);
    const body = document.getElementById(rows[1]!.getAttribute('aria-controls')!)!;
    expect(body.hidden).toBe(true);
    expect(body.contains(screen.getByTestId('tick-t2'))).toBe(true);
    fireEvent.click(rows[1]!);
    expect(rows[1]!.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);
  });

  it('is a native button that takes keyboard focus, so Enter and Space toggle it', () => {
    show();
    const toggle = screen.getByRole('button', { name: /checked/ });
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('type')).toBe('button');
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
  });

  it('keeps its open state and the ticks already shown when a new tick arrives', () => {
    const view = show(RUNS.slice(0, 2));
    const toggle = screen.getByRole('button', { name: /checked/ });
    fireEvent.click(toggle);
    const first = screen.getByTestId('tick-t1');
    view.rerender(
      <QuietTicks
        tick={TICK}
        runs={RUNS}
        render={(run) => (
          <p key={run.id} data-testid={`tick-${run.id}`}>
            Tick {run.id}
          </p>
        )}
      />,
    );
    expect(screen.getByRole('button', { name: /checked/ }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(screen.getByTestId('tick-t1')).toBe(first);
    expect(screen.getByRole('button', { name: /checked/ }).textContent).toContain(
      'checked 3 times',
    );
  });
});
