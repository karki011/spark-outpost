// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Approval, SparkAction } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { useSettingsRequests } from '../../settings/settings-request.ts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function card(action: SparkAction, title: string): Approval {
  return {
    id: '5f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d',
    runId: '6f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d',
    toolCallId: 'spark:create_ticket:1',
    kind: 'spark_action',
    title,
    payload: {
      command: null,
      cwd: null,
      paths: [],
      diffs: [],
      truncated: false,
      sparkAction: action,
    },
    payloadHash: 'sha256:abc',
    options: [
      { optionId: 'confirm', name: 'Create ticket', kind: 'allow_once' },
      { optionId: 'decline', name: 'Don’t', kind: 'reject_once' },
    ],
    status: 'pending',
    reason: null,
    decisionOptionId: null,
    scope: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-09-30T10:00:00.000Z',
  };
}

const create: SparkAction = {
  action: 'create_ticket',
  source: 'linear',
  parent: null,
  team: null,
  fields: [],
  project: 'ENG',
  title: 'Crash on save',
  description: 'Steps',
  type: null,
  priority: 'high',
  labels: ['bug'],
  assignToMe: true,
};

function show(approval: Approval) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApprovalCard approval={approval} provider="claude" agent="Bolt" repo={null} />
    </QueryClientProvider>,
  );
}

function SettingsListener({ onOpen }: { onOpen: (section: string) => void }) {
  useSettingsRequests(onOpen);
  return null;
}

describe('SparkActionCard', () => {
  it('shows the exact SQL and each row and approves only that preview once', async () => {
    const ids = ['5f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d', '6f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d'];
    const sql = "UPDATE chats SET title='New' WHERE id IN ('" + ids.join("','") + "')";
    const rows = ids.map((id, i) => ({
      id,
      field: 'chats.title',
      before: 'Old ' + i,
      after: 'New',
      version: '2',
    }));
    const approval = card({ action: 'db_write', sql, rows }, 'Apply these database changes?');
    approval.options[0]!.name = 'Approve once';
    const decide = vi.spyOn(approvalsApi, 'decide').mockReturnValue(new Promise(() => undefined));
    show(approval);
    expect(screen.getByText(sql).textContent).toBe(sql);
    expect(screen.getByText('2 rows affected')).toBeTruthy();
    for (const row of rows) {
      expect(screen.getByText(row.id)).toBeTruthy();
      expect(screen.getByText(JSON.stringify(row.before))).toBeTruthy();
    }
    expect(screen.getAllByText('"New"')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Approve once' }));
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith(approval.id, {
        optionId: 'confirm',
        scope: 'once',
        payloadHash: approval.payloadHash,
      }),
    );
  });

  it('shows where the ticket goes and sends only the fields the user changed', async () => {
    const decide = vi.spyOn(approvalsApi, 'decide').mockResolvedValue({
      ...card(create, 'Create this ticket? Crash on save'),
      status: 'allowed',
      decisionOptionId: 'confirm',
      scope: 'once',
      decidedBy: 'user',
      decidedAt: '2026-09-30T10:01:00.000Z',
    });
    show(card(create, 'Create this ticket? Crash on save'));
    const group = screen.getByRole('group', { name: /Create this ticket\?/ });
    expect(group.textContent).toContain('Linear · ENG');
    expect(group.textContent).toContain('Nothing happens until you confirm');

    fireEvent.change(within(group).getByLabelText('Title'), {
      target: { value: 'Crash when saving' },
    });
    fireEvent.click(within(group).getByRole('button', { name: 'Priority' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Urgent/ }));
    fireEvent.click(within(group).getByRole('button', { name: 'Create ticket' }));

    await waitFor(() => expect(decide).toHaveBeenCalled());
    expect(decide).toHaveBeenCalledWith('5f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d', {
      optionId: 'confirm',
      scope: 'once',
      payloadHash: 'sha256:abc',
      edits: { title: 'Crash when saving', priority: 'urgent' },
    });
  });

  it('declines without edits and warns before taking over someone else’s ticket', async () => {
    const decide = vi.spyOn(approvalsApi, 'decide').mockReturnValue(new Promise(() => undefined));
    show(
      card(
        {
          action: 'assign_ticket',
          ticket: { source: 'jira', key: 'WEB-4', title: 'Login', url: null },
          currentAssignee: 'Jordan Lee',
          currentAssigneeId: 'acc-2',
          to: 'me',
        },
        'Change who owns this ticket? WEB-4',
      ),
    );
    const group = screen.getByRole('group', { name: /Change who owns this ticket\?/ });
    expect(group.textContent).toContain(
      'WEB-4 is assigned to Jordan Lee. Confirming takes it over.',
    );
    expect(within(group).queryByRole('textbox')).toBeNull();

    fireEvent.click(within(group).getByRole('button', { name: 'Don’t' }));

    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith('5f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d', {
        optionId: 'decline',
        scope: 'once',
        payloadHash: 'sha256:abc',
      }),
    );
  });

  it('shows the exact MCP command, the names that need values and no editable fields', () => {
    const opened = vi.fn();
    render(<SettingsListener onOpen={opened} />);
    show(
      card(
        {
          action: 'add_mcp_server',
          name: 'github',
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-github', 'two words'],
          url: null,
          envNames: ['GITHUB_TOKEN'],
          headerNames: [],
          needsValues: ['GITHUB_TOKEN'],
          turnOn: 'off',
        },
        'Add this MCP server? github',
      ),
    );
    const group = screen.getByRole('group', { name: /Add this MCP server\?/ });
    expect(group.textContent).toContain('github · Command on your computer');
    expect(group.textContent).toContain("npx -y @modelcontextprotocol/server-github 'two words'");
    expect(group.textContent).toContain('This command runs on your computer');
    expect(group.textContent).toContain('Needs a value for GITHUB_TOKEN');
    expect(group.textContent).toContain('Off until you fill its values and turn it on');
    expect(group.textContent).toContain('new agent sessions');
    expect(group.textContent).not.toContain('You can edit it first');
    expect(within(group).queryByRole('textbox')).toBeNull();

    fireEvent.click(within(group).getByRole('button', { name: 'Open MCP servers' }));
    expect(opened).toHaveBeenCalledWith('mcp');
  });

  it('says where an MCP server is switched and what a removal takes with it', () => {
    const server = {
      serverId: '8f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d',
      name: 'docs',
      transport: 'http' as const,
      command: null,
      args: [],
      url: 'https://mcp.example.com/v1',
      envNames: [],
      headerNames: ['Authorization'],
      needsValues: [],
    };
    show(
      card(
        {
          action: 'switch_mcp_server',
          ...server,
          fingerprint: 'sha256:abc',
          place: 'project',
          project: { id: '9f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d', name: 'webapp' },
          state: 'on',
        },
        'Switch this MCP server? docs',
      ),
    );
    const switching = screen.getByRole('group', { name: /Switch this MCP server\?/ });
    expect(switching.textContent).toContain('https://mcp.example.com/v1');
    expect(switching.textContent).toContain('Camp webapp: on');
    expect(switching.textContent).not.toContain('runs on your computer');
    cleanup();

    show(card({ action: 'remove_mcp_server', ...server }, 'Remove this MCP server? docs'));
    const removing = screen.getByRole('group', { name: /Remove this MCP server\?/ });
    expect(removing.textContent).toContain('Removed with its saved values');
  });

  it('shows the concrete status a ticket moves to and lets the user pick another', async () => {
    const move: SparkAction = {
      action: 'transition_ticket',
      ticket: { source: 'jira', key: 'CP-48243', title: 'Export', url: null },
      from: 'In Review',
      status: 'done',
      to: 'Done',
      choices: ['To Do', 'In Review', 'Done', 'Rejected'],
    };
    const decide = vi.spyOn(approvalsApi, 'decide').mockReturnValue(new Promise(() => undefined));
    show(card(move, 'Move this ticket? CP-48243 → Done'));
    const group = screen.getByRole('group', { name: /Move this ticket\?/ });

    expect(within(group).getByRole('button', { name: 'Move to' }).textContent).toBe('Done');
    fireEvent.click(within(group).getByRole('button', { name: 'Move to' }));
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual([
      'To Do',
      'In Review',
      'Done',
      'Rejected',
    ]);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Rejected' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Create ticket' }));

    await waitFor(() => expect(decide).toHaveBeenCalled());
    expect(decide.mock.calls[0]![1]).toMatchObject({ edits: { to: 'Rejected' } });
  });

  it('shows the parent and team a Jira ticket is created under', () => {
    show(
      card(
        {
          ...create,
          source: 'jira',
          project: 'API',
          parent: 'API-95',
          team: { field: 'customfield_10001', id: 'team-1', name: 'Platform' },
        },
        'Create this ticket? Crash on save',
      ),
    );
    const group = screen.getByRole('group', { name: /Create this ticket\?/ });
    expect(group.textContent).toContain('ParentAPI-95');
    expect(group.textContent).toContain('TeamPlatform');
  });

  it('shows parent, type and team before and after a Jira change', () => {
    const facts = {
      summary: 'Upload',
      description: '',
      labels: [],
      priority: null,
    };
    show(
      card(
        {
          action: 'jira_edit',
          op: 'update',
          ticket: {
            key: 'API-77',
            title: 'Upload',
            url: 'https://example.atlassian.net/browse/API-77',
          },
          updated: '2026-10-01T00:00:00.000+0000',
          changes: { parent: 'API-95', issueType: 'Story' },
          before: { ...facts, parent: null, type: 'Task', team: null },
          after: { ...facts, parent: 'API-95', type: 'Story', team: 'Payments' },
          comment: null,
          subtasks: [],
          rows: [],
          targets: [],
          plan: null,
        },
        'Change this ticket? API-77 Upload',
      ),
    );
    const group = screen.getByRole('group', { name: /Change this ticket\?/ });
    expect(group.textContent).toContain('TypeTask → Story');
    expect(group.textContent).toContain('ParentNone → API-95');
    expect(group.textContent).toContain('TeamNone → Payments');
  });

  it('shows each Jira row before and after, and the other issues one card changes', () => {
    show(
      card(
        {
          action: 'jira_edit',
          op: 'update',
          ticket: { key: 'WEB-1', title: 'Login', url: null },
          updated: '2026-10-01T00:00:00.000+0000',
          changes: {},
          before: null,
          after: null,
          comment: null,
          subtasks: [],
          rows: [
            { key: 'WEB-1', label: 'Assignee', before: 'Jordan Lee', after: 'Alex Example' },
            { key: 'WEB-2', label: 'Due date', before: null, after: '2026-12-01' },
            { key: null, label: 'Attachment', before: 'notes.txt', after: null },
          ],
          targets: [{ key: 'WEB-2', title: 'Logout', url: null, updated: null }],
          plan: { fields: {}, update: {} },
        },
        'Change this ticket? WEB-1 Login',
      ),
    );
    const group = screen.getByRole('group', { name: /Change this ticket\?/ });
    expect(group.textContent).toContain('Also changesWEB-2 · Logout');
    expect(group.textContent).toContain('WEB-1 · AssigneeJordan Lee → Alex Example');
    expect(group.textContent).toContain('WEB-2 · Due date2026-12-01');
    expect(group.textContent).toContain('Attachment (removed)notes.txt');
  });
});
