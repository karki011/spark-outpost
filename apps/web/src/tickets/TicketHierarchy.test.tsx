// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TicketDetail, TicketRelated, TicketStatus } from '@spark-outpost/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TicketCrumbs, TicketHierarchy } from './TicketHierarchy.tsx';
import { ancestorKeys } from './ticket-ancestors.ts';

afterEach(cleanup);

const item = (key: string, title: string, status: TicketStatus = 'todo'): TicketRelated => ({
  key,
  title,
  status,
  statusName: status === 'done' ? 'Done' : 'To Do',
  url: `https://acme.atlassian.net/browse/${key}`,
});

function detail(key: string, title: string, extra: Partial<TicketDetail> = {}): TicketDetail {
  return {
    source: 'jira',
    key,
    title,
    status: 'in_progress',
    statusName: 'In Progress',
    url: `https://acme.atlassian.net/browse/${key}`,
    updatedAt: '2026-09-27T12:00:00.000Z',
    project: 'WEB',
    priority: null,
    sprint: null,
    priorityRank: 0,
    assignedTo: null,
    labels: [],
    dueDate: null,
    doneAt: null,
    reporter: null,
    createdAt: null,
    description: '',
    assignee: null,
    comments: [],
    links: [],
    subtasks: [],
    ...extra,
  };
}

const epic = detail('WEB-12', 'Reporting v2', {
  type: 'Epic',
  subtasks: [item('WEB-90', 'Saved views', 'done'), item('WEB-100', 'CSV and Excel exports')],
});
const story = detail('WEB-100', 'CSV and Excel exports', {
  type: 'Story',
  parent: item('WEB-12', 'Reporting v2'),
  subtasks: [
    item('WEB-131', 'Excel export', 'done'),
    item('WEB-142', 'Export as CSV'),
    item('WEB-150', 'Background exports'),
  ],
});
const current = detail('WEB-142', 'Export as CSV', {
  parent: item('WEB-100', 'CSV and Excel exports'),
  subtasks: [item('WEB-143', 'Escape commas', 'done'), item('WEB-144', 'Download button')],
});

function renderTree(onOpen = vi.fn()) {
  render(
    <TicketHierarchy
      chain={[epic, story]}
      current={current}
      loading={false}
      failed={false}
      sourceName="Jira"
      onOpen={onOpen}
    />,
  );
  return onOpen;
}

describe('TicketHierarchy', () => {
  it('opens the path from the top ticket down to this one and folds the other tickets', () => {
    renderTree();
    const tree = screen.getByRole('region', { name: 'Hierarchy' });
    const keys = within(tree)
      .getAllByText(/^WEB-\d+$/)
      .map((key) => key.textContent);
    expect(keys).toEqual(['WEB-12', 'WEB-100', 'WEB-142', 'WEB-143', 'WEB-144']);
    expect(screen.getByText('2 more under WEB-100')).toBeTruthy();
    expect(screen.getByText('1 more under WEB-12')).toBeTruthy();
    expect(screen.getAllByText('1 of 2 done')).toHaveLength(2);
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    expect(
      screen.getByText('Export as CSV', { selector: '.tk-tree-title' }).closest('[aria-current]'),
    ).toBeTruthy();
  });

  it('shows the other tickets under a parent in their own order when asked', () => {
    renderTree();
    const more = screen.getByRole('button', { name: '2 more under WEB-100' });
    more.focus();
    fireEvent.click(more);
    expect(document.activeElement?.textContent).toBe('Show fewer under WEB-100');
    const keys = screen.getAllByText(/^WEB-1[0-9]{2}$/).map((key) => key.textContent);
    expect(keys).toEqual(['WEB-100', 'WEB-131', 'WEB-142', 'WEB-143', 'WEB-144', 'WEB-150']);
    const fewer = screen.getByRole('button', { name: 'Show fewer under WEB-100' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    fewer.focus();
    fireEvent.click(fewer);
    expect(document.activeElement?.textContent).toBe('2 more under WEB-100');
    expect(screen.queryByText('WEB-131')).toBeNull();
  });

  it('folds and unfolds a branch', () => {
    renderTree();
    const fold = screen.getByRole('button', { name: 'Hide the work under WEB-142' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    expect(screen.queryByText('WEB-143')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Show the work under WEB-142' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('opens any other ticket in the tree, but not the one already open', () => {
    const onOpen = renderTree();
    fireEvent.click(screen.getByRole('button', { name: /WEB-12 Reporting v2/ }));
    fireEvent.click(screen.getByRole('button', { name: /WEB-144 Download button/ }));
    expect(onOpen.mock.calls).toEqual([['WEB-12'], ['WEB-144']]);
    expect(screen.queryByRole('button', { name: /^WEB-142 Export as CSV/ })).toBeNull();
  });

  it('shows nothing for a ticket with no parent and no work under it', () => {
    const { container } = render(
      <TicketHierarchy
        chain={[]}
        current={detail('WEB-1', 'Alone')}
        loading={false}
        failed={false}
        sourceName="Jira"
        onOpen={vi.fn()}
      />,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('TicketCrumbs', () => {
  it('lists every ticket above this one, top first, with its type', () => {
    const onOpen = vi.fn();
    render(<TicketCrumbs chain={[epic, story]} nearest={null} onOpen={onOpen} />);
    const crumbs = within(screen.getByRole('navigation', { name: 'Parents' })).getAllByRole(
      'button',
    );
    expect(crumbs.map((crumb) => crumb.getAttribute('aria-label'))).toEqual([
      'Epic WEB-12 Reporting v2',
      'Story WEB-100 CSV and Excel exports',
    ]);
    fireEvent.click(crumbs[1]!);
    expect(onOpen).toHaveBeenCalledWith('WEB-100');
  });

  it('shows the nearest parent while the rest are loading', () => {
    render(<TicketCrumbs chain={[]} nearest={{ key: 'WEB-100', title: 'CSV' }} onOpen={vi.fn()} />);
    expect(screen.getByRole('button', { name: /WEB-100/ })).toBeTruthy();
  });
});

describe('ancestorKeys', () => {
  it('follows parents through loaded tickets and stops at a loop', () => {
    const loaded = new Map([
      ['WEB-100', story],
      ['WEB-12', detail('WEB-12', 'Loop', { parent: item('WEB-142', 'back down') })],
    ]);
    expect(ancestorKeys(current, (key) => loaded.get(key))).toEqual(['WEB-100', 'WEB-12']);
  });
});
