// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GithubReviewLive } from '@spark-outpost/contracts';
import { ReviewLive } from './ReviewLive.tsx';
import { review, reviewStep } from './review-fixture.ts';

const openWorkflowRun = vi.hoisted(() => vi.fn());
vi.mock('../../crew-flows/run-route.ts', () => ({ openWorkflowRun }));

afterEach(() => {
  cleanup();
  openWorkflowRun.mockClear();
});

const STARTED = '2026-11-15T14:00:00Z';
const NOW = Date.parse('2026-11-15T14:01:22Z');

const running = review({
  state: 'running',
  startedAt: STARTED,
  finishedAt: null,
  steps: [
    reviewStep(),
    reviewStep({
      stepId: 'security',
      label: 'Security pass',
      state: 'running',
      outcome: null,
      startedAt: '2026-11-15T14:00:48Z',
      finishedAt: null,
    }),
    reviewStep({
      stepId: 'write',
      label: 'Write up',
      state: 'waiting',
      outcome: null,
      startedAt: null,
      finishedAt: null,
    }),
  ],
});

const live: GithubReviewLive = {
  steps: [
    {
      stepId: 'read',
      activity: [{ name: 'Read `README.md`', done: true, kind: 'read', at: 4000 }],
    },
    {
      stepId: 'security',
      activity: [
        { name: 'Read `src/auth/session.ts`', done: true, kind: 'read', at: 52000 },
        { name: 'Ran `pnpm test auth`', done: false, kind: 'execute', at: null },
      ],
    },
  ],
  text: '[High] src/auth/session.ts:88 The refresh token is written to the log.\nStill reading.',
};

function show(overrides: Partial<Parameters<typeof ReviewLive>[0]> = {}) {
  const onStop = vi.fn();
  render(
    <ReviewLive
      review={running}
      live={live}
      now={NOW}
      busy={false}
      onStop={onStop}
      {...overrides}
    />,
  );
  return onStop;
}

describe('the live review', () => {
  it('names the reviewer, the commit and the time so far', () => {
    show();
    const card = screen.getByRole('region', { name: 'Review in progress' });
    expect(within(card).getByText('Wren is reviewing')).toBeTruthy();
    expect(within(card).getByText('a41c9e2')).toBeTruthy();
    expect(within(card).getByRole('timer', { name: 'Elapsed time' }).textContent).toBe('1:22');
  });

  it('lists each step with its state as a word', () => {
    show();
    const steps = screen
      .getAllByRole('listitem')
      .filter((item) => item.classList.contains('rv-step'));
    expect(steps.map((step) => step.getAttribute('data-state'))).toEqual([
      'succeeded',
      'running',
      'waiting',
    ]);
    expect(within(steps[0] as HTMLElement).getByText('Done')).toBeTruthy();
    expect(within(steps[1] as HTMLElement).getByText('Working')).toBeTruthy();
    expect(within(steps[2] as HTMLElement).getByText('Waiting')).toBeTruthy();
  });

  it('shows what the running step is doing and nothing for the others', () => {
    show();
    const feed = screen.getByRole('list', { name: 'What Security pass is doing' });
    const rows = within(feed).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('src/auth/session.ts');
    expect(rows[1]?.getAttribute('data-now')).toBe('');
    expect(rows[1]?.textContent).toContain('now');
    expect(screen.queryByRole('list', { name: 'What Read the change is doing' })).toBeNull();
    expect(screen.queryByText('README.md')).toBeNull();
  });

  it('distinguishes pending live data from a completed review', () => {
    show({ live: undefined, review: { ...running, startedFrom: 'github_auto' } });
    expect(screen.getByText('Loading review activity')).toBeTruthy();
    expect(screen.getByText(/Automatic review · Spark/)).toBeTruthy();
    expect(screen.queryByText('No findings')).toBeNull();
  });

  it('keeps the last findings when refreshing activity fails', () => {
    show({ liveError: 'Disconnected' });
    expect(screen.getByRole('alert').textContent).toContain('Disconnected');
    expect(screen.getByRole('region', { name: 'Findings so far' })).toBeTruthy();
    expect(screen.queryByText('Loading review activity')).toBeNull();
  });

  it('lists the findings marked so far', () => {
    show();
    const found = screen.getByRole('region', { name: 'Findings so far' });
    expect(within(found).getByText('High')).toBeTruthy();
    expect(within(found).getByText('The refresh token is written to the log.')).toBeTruthy();
    expect(within(found).getByText('More may follow')).toBeTruthy();
    expect(within(found).queryByText('Still reading.')).toBeNull();
  });

  it('has no findings section before the first one', () => {
    show({ live: undefined });
    expect(screen.queryByRole('region', { name: 'Findings so far' })).toBeNull();
  });

  it('stops the review and opens its run', () => {
    const onStop = show();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open run' }));
    expect(openWorkflowRun).toHaveBeenCalledWith(running.workflowRunId);
  });

  it('keeps Stop disabled while a request is on its way', () => {
    show({ busy: true });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Stop' }).disabled).toBe(true);
  });

  it('offers no Stop for a review a chat started', () => {
    show({
      review: { ...running, chatId: '33333333-3333-4333-8333-333333333333' },
      onStop: null,
    });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByText('Started in a chat. Stop it there.')).toBeTruthy();
  });

  it('says a queued review has not started and shows no clock', () => {
    show({
      review: review({ state: 'queued', startedAt: null, finishedAt: null }),
      live: undefined,
    });
    expect(screen.getByText('Wren will review soon')).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
  });
});
