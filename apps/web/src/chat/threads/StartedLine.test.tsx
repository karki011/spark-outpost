// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThreadsStart } from '@spark-outpost/contracts';
import { StartedLines } from './StartedLine.tsx';

const PARENT = '11111111-1111-4111-8111-111111111111';
const RUN = '44444444-4444-4444-8444-444444444444';
const OTHER_RUN = '55555555-5555-4555-8555-555555555555';

const START: ThreadsStart = {
  runId: RUN,
  threads: [
    { id: '22222222-2222-4222-8222-222222222222', title: 'Payments API', held: false },
    { id: '33333333-3333-4333-8333-333333333333', title: 'E2E tests', held: true },
  ],
  notStarted: [{ title: 'Docs', reason: 'Its project folder is missing.' }],
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(starts: readonly ThreadsStart[], runIds: readonly string[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <StartedLines parentId={PARENT} starts={starts} runIds={runIds} onOpenChat={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('what stands under the turn that started threads', () => {
  it('counts the threads and keeps what did not start in view', () => {
    show([START], [RUN]);
    expect(screen.getByRole('button').textContent).toContain('2 threads');
    expect(screen.getByRole('status').textContent).toBe(
      'Not started: Docs. Its project folder is missing.',
    );
  });

  it('keeps one line for a turn that started threads more than once', () => {
    const later = { id: '66666666-6666-4666-8666-666666666666', title: 'Docs', held: false };
    show([START, { ...START, threads: [START.threads[0]!, later], notStarted: [] }], [RUN]);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button').textContent).toContain('3 threads');
  });

  it('shows nothing under another turn', () => {
    expect(show([START], [OTHER_RUN]).container.textContent).toBe('');
  });

  it('says only what did not start when nothing did', () => {
    show([{ ...START, threads: [] }], [RUN]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
  });
});
