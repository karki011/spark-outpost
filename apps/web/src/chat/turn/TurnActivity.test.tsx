// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptySubagentRecord, type Run, type SubagentRow } from '@spark-outpost/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { OpenAgentsContext } from '../subagents/SubagentsLine.tsx';
import { TurnActivity } from './TurnActivity.tsx';

afterEach(cleanup);

const run = { id: 'run', createdAt: '2026-10-24T12:00:00Z', startedAt: null, usage: null } as Run;
const rows: SubagentRow[] = ['Builder', 'Verifier'].map((name) => ({
  ...emptySubagentRecord,
  id: name,
  name,
  task: name,
  parentId: null,
  state: 'working',
  step: null,
  startedAt: null,
  endedAt: null,
}));

it('shows individual workers below the running status and opens Work', () => {
  const open = vi.fn();
  const { container } = render(
    <OpenAgentsContext value={open}>
      <TurnActivity
        run={run}
        subagents={rows}
        working
        waiting={false}
        background={null}
        lead={{ label: 'Running 2 agents', since: null, repeatsRow: true }}
      />
    </OpenAgentsContext>,
  );
  expect(screen.getByText('Running 2 agents')).toBeTruthy();
  expect(screen.queryByText('Working')).toBeNull();
  expect(container.querySelector('.activity-scout')).toBeNull();
  expect(screen.getByText('Builder')).toBeTruthy();
  expect(screen.getByText('Verifier')).toBeTruthy();
  expect(container.querySelector('.turn-working .sl')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'View agents' }));
  expect(open).toHaveBeenCalledExactlyOnceWith('run');
});

it('hides the worker row while the lead continues after its workers finish', () => {
  render(
    <TurnActivity
      run={run}
      subagents={rows.map((row) => ({ ...row, state: 'done' }))}
      working
      waiting={false}
      background={null}
      lead={{ label: 'Opening pull request', since: Date.now() - 42_000 }}
    />,
  );
  const line = document.querySelector('.turn-working')!;
  expect(line.querySelector('.turn-working-now')!.textContent).toMatch(
    /^Opening pull request · 4[23]s$/,
  );
  expect(line.querySelector('.turn-working-turn')!.textContent).toMatch(/^ · Turn \d/);
  expect(screen.queryByText(/writing up/i)).toBeNull();
  expect(screen.queryByRole('button', { name: 'View agents' })).toBeNull();
});

it.each([
  { agents: 1, tasks: 0, names: ['Builder'] },
  { agents: 0, tasks: 0, names: [], wakesAt: Date.now() + 60000 },
])('keeps background and sleep controls without a competing running line', (background) => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <TurnActivity
        run={run}
        subagents={rows}
        working
        waiting={false}
        background={background}
        lead={{ label: 'Thinking', since: null }}
      />
    </QueryClientProvider>,
  );
  expect(container.querySelector('.turn-working')).toBeNull();
  expect(screen.getAllByRole('status')).toHaveLength(2);
  expect(
    screen.getByRole('button', {
      name: background.agents ? 'Stop background tasks' : 'Stop waiting',
    }),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'View agents' })).toBeTruthy();
});

it('keeps a working line with a stop while the strip lists the background task it waits on', () => {
  const stop = vi.fn();
  const task = {
    id: 'b1',
    title: 'Run the database tests',
    command: 'pnpm test:db',
    state: 'running',
    canStop: true,
    hasOutput: false,
    startedAt: Date.now() - 5_000,
  } as const;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TurnActivity
        run={run}
        subagents={[]}
        tasks={[task]}
        working
        waiting={false}
        background={{ agents: 0, tasks: 1, names: [] }}
        lead={{ label: 'Thinking', since: null }}
        stops={{ turn: { label: 'Stop the turn', stopping: false, stop }, sparks: null }}
      />
    </QueryClientProvider>,
  );
  const line = document.querySelector('.turn-working')!;
  expect(line.querySelector('b')?.textContent).toBe('Waiting on 1 background task');
  expect(line.querySelector('.turn-working-now')?.textContent).toMatch(/ · [56]s$/);
  expect(document.querySelector('.background-work')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Esc to stop' }));
  expect(stop).toHaveBeenCalledOnce();
});

it.each([true, false])(
  'retains worker access when waiting=%s and no active status is shown',
  (waiting) => {
    const { container } = render(
      <TurnActivity
        run={run}
        subagents={rows}
        working={waiting}
        waiting={waiting}
        background={null}
        lead={{ label: 'Thinking', since: null }}
      />,
    );
    expect(container.querySelector('.turn-working')).toBeNull();
    expect(!!screen.queryByRole('button', { name: 'View agents' })).toBe(waiting);
  },
);

it('opens the streaming thought from the working line and follows new text', () => {
  const props = { run, subagents: [], working: true, waiting: false, background: null };
  const { rerender } = render(
    <TurnActivity {...props} lead={{ label: 'Thinking', since: null, thought: 'Check the' }} />,
  );
  const toggle = screen.getByRole('button', { name: /^Thinking/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('group', { name: 'Thinking' })).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('group', { name: 'Thinking' }).textContent).toBe('Check the');
  rerender(
    <TurnActivity
      {...props}
      lead={{ label: 'Thinking', since: null, thought: 'Check the tests' }}
    />,
  );
  expect(screen.getByRole('group', { name: 'Thinking' }).textContent).toBe('Check the tests');
  rerender(<TurnActivity {...props} lead={{ label: 'Read a.ts', since: null }} />);
  expect(screen.queryByRole('button', { name: /^Read/ })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Thinking' })).toBeNull();
});

it('keeps focus on the working line when the focused thought goes away', () => {
  const props = { run, subagents: [], working: true, waiting: false, background: null };
  const { container, rerender } = render(
    <TurnActivity {...props} lead={{ label: 'Thinking', since: null, thought: 'Check' }} />,
  );
  const toggle = screen.getByRole('button', { name: /^Thinking/ });
  toggle.focus();
  fireEvent.click(toggle);
  screen.getByRole('group', { name: 'Thinking' }).focus();
  rerender(<TurnActivity {...props} lead={{ label: 'Read a.ts', since: null }} />);
  expect(document.activeElement).toBe(container.querySelector('.turn-working'));
});

it('offers View on the line only while the turn waits on Sparks that have a card', () => {
  const view = vi.fn();
  const waitingOnSparks = { label: 'Waiting on 3 Sparks', since: null, onSparks: true } as const;
  const { rerender } = render(
    <TurnActivity
      run={run}
      subagents={[]}
      working
      waiting={false}
      background={null}
      lead={waitingOnSparks}
      onViewSparks={view}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'View what the Sparks are doing' }));
  expect(view).toHaveBeenCalledOnce();
  rerender(
    <TurnActivity
      run={run}
      subagents={[]}
      working
      waiting={false}
      background={null}
      lead={{ label: 'Thinking', since: null }}
      onViewSparks={view}
    />,
  );
  expect(screen.queryByRole('button', { name: 'View what the Sparks are doing' })).toBeNull();
  rerender(
    <TurnActivity
      run={run}
      subagents={[]}
      working
      waiting={false}
      background={null}
      lead={waitingOnSparks}
    />,
  );
  expect(screen.queryByRole('button', { name: 'View what the Sparks are doing' })).toBeNull();
});

it('stops only the Sparks or the whole turn from the line', () => {
  const stopSparks = vi.fn();
  const stopTurn = vi.fn();
  const waitingOnSpark = { label: 'Waiting on Triage', since: null, onSparks: true } as const;
  const props = { run, subagents: [], working: true, waiting: false, background: null };
  const turn = { label: 'Stop the turn', stopping: false, stop: stopTurn };
  const sparks = { label: 'Stop Triage', stopping: false, stop: stopSparks };
  const { rerender } = render(
    <TurnActivity {...props} lead={waitingOnSpark} stops={{ turn, sparks }} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Stop Triage' }));
  expect(stopSparks).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Esc stops the turn' }));
  expect(stopTurn).toHaveBeenCalledOnce();
  rerender(
    <TurnActivity
      {...props}
      lead={waitingOnSpark}
      stops={{ turn, sparks: { ...sparks, stopping: true } }}
    />,
  );
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Stopping…' }).disabled).toBe(true);
  rerender(
    <TurnActivity
      {...props}
      lead={{ label: 'Thinking', since: null }}
      stops={{ turn: { ...turn, stopping: true }, sparks }}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Stop Triage' })).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Stopping…' }).disabled).toBe(true);
  rerender(
    <TurnActivity
      {...props}
      lead={waitingOnSpark}
      stops={{ turn, sparks: { ...sparks, error: "Couldn't stop: offline" } }}
    />,
  );
  expect(screen.getByRole('alert').textContent).toBe("Couldn't stop: offline");
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Stop Triage' }).disabled).toBe(
    false,
  );
  rerender(<TurnActivity {...props} lead={{ label: 'Thinking', since: null }} />);
  expect(document.querySelector('.turn-working-stop')?.textContent).toBe('Esc to stop');
});

it('shows a usage-limit wait on the working line instead of a ticking turn clock', () => {
  const stop = vi.fn();
  const until = new Date(Date.now() + 15 * 60_000).toISOString();
  const waiting = { ...run, status: 'queued', usageWaitUntil: until } as Run;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TurnActivity
        run={waiting}
        subagents={[]}
        tasks={[]}
        working
        waiting={false}
        background={null}
        lead={{ label: 'Thinking', since: null }}
        stops={{ turn: { label: 'Stop the turn', stopping: false, stop }, sparks: null }}
      />
    </QueryClientProvider>,
  );
  const line = document.querySelector('.turn-working')!;
  expect(line.querySelector('.turn-working-now')?.textContent).toMatch(
    /^Waiting for usage limit · resumes at /,
  );
  expect(line.textContent).not.toContain('Thinking');
  expect(line.querySelector('.turn-working-turn')?.hasAttribute('hidden')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Esc to stop' }));
  expect(stop).toHaveBeenCalledOnce();
});
