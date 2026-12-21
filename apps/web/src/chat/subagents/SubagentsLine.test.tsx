// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { emptySubagentRecord, type SubagentRow } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentDockProvider, AgentDockTarget, TurnAgents } from './BackgroundAgents.tsx';
import { OpenAgentsContext, SubagentsLine } from './SubagentsLine.tsx';

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
});

afterEach(cleanup);

function row(id: string, state: SubagentRow['state']): SubagentRow {
  return {
    ...emptySubagentRecord,
    id,
    name: `Agent ${id}`,
    task: 'Inspect file ' + id,
    parentId: null,
    state,
    step: null,
    startedAt: null,
    endedAt: null,
  };
}

const rows = [row('a', 'done'), row('b', 'working'), row('c', 'working')];

describe('SubagentsLine', () => {
  it('renders nothing without sub-agents', () => {
    const { container } = render(<SubagentsLine runId="run-1" rows={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('hides finished workers even while a background task keeps the lead alive', () => {
    const ended = Array.from({ length: 34 }, (_, i) => row(String(i), 'done'));
    const renderTurn = (live: boolean, workers: SubagentRow[]) => (
      <TurnAgents runId="run" rows={workers} live={live} leadModel={null} />
    );
    const mixed = [
      ...ended,
      row('failed', 'failed'),
      row('stopped', 'cancelled'),
      row('only', 'working'),
    ];
    const { container, rerender } = render(renderTurn(true, mixed));
    expect(container.querySelectorAll('.chat-face')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Inspect file only, Working' })).toBeTruthy();
    rerender(renderTurn(true, ended));
    expect(container.firstChild).toBeNull();
    rerender(renderTurn(false, mixed));
    expect(container.firstChild).toBeNull();
  });

  it('keeps historical cards accessible without any preview faces', () => {
    const { container } = render(<SubagentsLine runId="run-1" rows={rows} />);
    expect(container.querySelector('.chat-face')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View agents' }));
    expect(screen.getAllByText('Inactive')).toHaveLength(2);
  });

  it('opens the agents in the side panel', () => {
    const open = vi.fn();
    render(
      <OpenAgentsContext value={open}>
        <TurnAgents runId="run-1" rows={rows} live leadModel={null} />
      </OpenAgentsContext>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'View agents' }));
    expect(open).toHaveBeenCalledExactlyOnceWith('run-1');
  });

  it('opens the side panel on the clicked worker', () => {
    const open = vi.fn();
    render(
      <OpenAgentsContext value={open}>
        <TurnAgents runId="run-1" rows={rows} live leadModel={null} />
      </OpenAgentsContext>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inspect file b, Working' }));
    expect(open).toHaveBeenCalledExactlyOnceWith('run-1', 'b');
  });

  it('shows the cards in place where there is no side panel', () => {
    render(<TurnAgents runId="run-1" rows={rows} live leadModel={null} />);
    const view = screen.getByRole('button', { name: 'View agents' });
    fireEvent.click(view);
    expect(view.getAttribute('aria-expanded')).toBe('true');
    expect(view.textContent).toBe('Hide agents');
    expect(
      within(screen.getByRole('list', { name: 'Sub-agents' })).getAllByRole('listitem'),
    ).toHaveLength(3);
  });

  it('opens the cards in place with the clicked worker expanded', () => {
    const detailed = rows.map((entry) => ({
      ...entry,
      steps: [{ name: 'Read `a.ts`', done: true }],
    }));
    render(<TurnAgents runId="run-1" rows={detailed} live leadModel={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect file c, Working' }));
    const names = [
      ...screen.getByRole('list', { name: 'Sub-agents' }).querySelectorAll('.ac-name'),
    ];
    expect(names.map((name) => name.getAttribute('aria-expanded'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(document.activeElement).toBe(names[1]);
    expect(scrolled).toHaveBeenCalled();
  });
});

it('bounds the live agent preview, opens a worker, and keeps another turn inline', () => {
  const open = vi.fn();
  const workers = Array.from({ length: 32 }, (_, i) => row(String(i), 'working'));
  const preview = (runId: string, agents = workers) => (
    <AgentDockProvider runId={runId}>
      <AgentDockTarget />
      <OpenAgentsContext value={open}>
        <TurnAgents runId="run" rows={agents} live leadModel={null} />
      </OpenAgentsContext>
    </AgentDockProvider>
  );
  const { container, rerender } = render(preview('run'));
  const status = within(container).getByRole('status');
  expect(status.textContent).toBe('32 agents working');
  const element = container.querySelector<HTMLElement>('.agent-dock')!;
  expect(container.querySelector('.sl')).toBeNull();
  expect(element.querySelectorAll('.chat-face')).toHaveLength(0);
  fireEvent.click(within(element).getByRole('button', { name: '32 agents working' }));
  const list = within(element).getByRole('group', { name: 'Background agents' });
  expect(within(list).getAllByRole('button')).toHaveLength(33);
  fireEvent.click(within(list).getByText('Inspect file 31'));
  expect(open).toHaveBeenCalledWith('run', '31');
  expect(within(element).queryByRole('group')).toBeNull();
  rerender(
    preview(
      'run',
      workers.map((w) => ({ ...w, state: 'done' })),
    ),
  );
  expect(element.childElementCount).toBe(0);
  expect(container.querySelector('.sl')).toBeNull();
  expect(status.textContent).toBe('No agents working');
  rerender(preview('other'));
  expect(element.childElementCount).toBe(0);
  expect(container.querySelector('.sl')).toBeTruthy();
});
