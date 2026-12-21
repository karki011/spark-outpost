// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThreadsStart } from '@spark-outpost/contracts';
import { OpenThreadsContext, StartedLines } from './StartedLine.tsx';

afterEach(cleanup);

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

describe('the line under the turn that started threads', () => {
  it('names the threads, the held ones and the ones that did not start, and opens the tab', () => {
    const open = vi.fn();
    render(
      <OpenThreadsContext value={open}>
        <StartedLines onOpenChat={vi.fn()} starts={[START]} runIds={[RUN]} />
      </OpenThreadsContext>,
    );
    expect(screen.getByText(/^Started 2 threads/).textContent).toBe(
      'Started 2 threads: Payments API, E2E tests',
    );
    expect(screen.getByText('Held until what they wait for has reported: E2E tests')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Not started: Docs. Its project folder is missing.',
    );
    const link = screen.getByRole('button', { name: 'Open the Threads tab' });
    expect(link.textContent).toBe('Threads ›');
    fireEvent.click(link);
    expect(open).toHaveBeenCalledOnce();
  });

  it('opens the selected chat directly by id, even when two threads share a title', () => {
    const openChat = vi.fn();
    const openTab = vi.fn();
    const threads = START.threads.map((chat) => ({ ...chat, title: 'Payments' }));
    render(
      <OpenThreadsContext value={openTab}>
        <StartedLines starts={[{ ...START, threads }]} runIds={[RUN]} onOpenChat={openChat} />
      </OpenThreadsContext>,
    );
    const links = screen.getAllByRole('button', { name: 'Open thread chat: Payments' });
    fireEvent.click(links[1]!);
    expect(openChat).toHaveBeenCalledExactlyOnceWith(threads[1]!.id);
    expect(openTab).not.toHaveBeenCalled();
  });

  it('shows nothing under another turn', () => {
    const { container } = render(
      <StartedLines onOpenChat={vi.fn()} starts={[START]} runIds={[OTHER_RUN]} />,
    );
    expect(container.textContent).toBe('');
  });

  it('says only what did not start when nothing did', () => {
    render(
      <StartedLines onOpenChat={vi.fn()} starts={[{ ...START, threads: [] }]} runIds={[RUN]} />,
    );
    expect(screen.queryByText(/^Started/)).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
  });
});
