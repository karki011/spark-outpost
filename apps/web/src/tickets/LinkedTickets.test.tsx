// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TicketDetail } from '@spark-outpost/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkedTickets } from './LinkedTickets.tsx';

afterEach(cleanup);

const row = (key: string, title: string, relation?: string) => ({
  key,
  title,
  status: 'todo' as const,
  statusName: 'To Do',
  url: `https://acme.atlassian.net/browse/${key}`,
  ...(relation ? { relation } : {}),
});

function ticket(extra: Partial<TicketDetail>): TicketDetail {
  return {
    source: 'jira',
    key: 'WEB-1',
    title: 'Export CSV',
    status: 'in_progress',
    statusName: 'In Progress',
    url: 'https://acme.atlassian.net/browse/WEB-1',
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

describe('LinkedTickets', () => {
  it('groups links by relation and leaves the parent and subtasks to the hierarchy', () => {
    render(
      <LinkedTickets
        ticket={ticket({
          parent: row('WEB-100', 'CSV epic'),
          subtasks: [row('WEB-2', 'Header row')],
          relations: [
            { ...row('WEB-7', 'Ship the report'), relation: 'blocks' },
            { ...row('WEB-8', 'Docs'), relation: 'blocks' },
            { ...row('API-9', 'Endpoint'), relation: 'is blocked by' },
          ],
        })}
        onOpen={vi.fn()}
      />,
    );

    const headings = screen.getAllByRole('heading', { level: 5 }).map((h) => h.textContent);
    expect(headings).toEqual(['Blocks', 'Is blocked by']);
    const blocks = screen.getByRole('heading', { name: 'Blocks' }).parentElement!;
    expect(
      within(blocks)
        .getAllByText(/^WEB-/)
        .map((key) => key.textContent),
    ).toEqual(['WEB-7', 'WEB-8']);
    expect(screen.queryByText('WEB-100')).toBeNull();
    expect(screen.queryByText('WEB-2')).toBeNull();
  });

  it('shows nothing when there is no link', () => {
    const { container } = render(
      <LinkedTickets
        ticket={ticket({ parent: row('WEB-100', 'CSV epic'), relations: [] })}
        onOpen={vi.fn()}
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('opens a linked ticket in Spark, even one that is not in the inbox', () => {
    const onOpen = vi.fn();
    render(
      <LinkedTickets
        ticket={ticket({ relations: [{ ...row('API-9', 'Endpoint'), relation: 'relates to' }] })}
        onOpen={onOpen}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /API-9/ }));
    expect(onOpen).toHaveBeenCalledWith('jira', 'API-9');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
