// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TEAMMATE_COLORS,
  TEAMMATE_SHAPES,
  workflowScheduleSchema,
  workflowSchema,
  workflowTriggersSchema,
  type WorkflowRun,
  type WorkflowUsage,
} from '@spark-outpost/contracts';
import { customAgentsKey } from '../api/custom-agents.ts';
import { setupKey } from '../api/setup.ts';
import type { CrewSpark } from './spark-lookup.ts';
import { WorkflowViewBody } from './WorkflowView.tsx';

vi.mock('./FlowGraph.tsx', () => ({
  default: ({ label }: { label: string }) => <div role="img" aria-label={label} />,
}));

afterEach(cleanup);

const PIP = '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c01';
const WREN = '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c02';

const spark = (id: string, name: string): CrewSpark => ({
  id,
  name,
  role: 'Reviewer',
  face: { shape: TEAMMATE_SHAPES[0], color: TEAMMATE_COLORS[0] },
  provider: null,
  model: null,
  effort: null,
  agentMode: null,
});

const sparks = [spark(PIP, 'Pip'), spark(WREN, 'Wren')];
const sparkById = new Map(sparks.map((entry) => [entry.id, entry]));

const workflow = workflowSchema.parse({
  id: 'release-check',
  name: 'Release check',
  steps: [
    { id: 'tests', sparkId: PIP, prompt: 'Run the suite and name what fails.' },
    { id: 'notes', sparkId: WREN, dependsOn: ['tests'], onFailure: 'continue' },
  ],
});

const run = (id: string, status: WorkflowRun['status']): WorkflowRun => ({
  id,
  workflowId: 'release-check',
  workflowName: 'Release check',
  kind: 'run',
  source: 'schedule',
  status,
  conversationId: null,
  pull: null,
  runId: null,
  stoppedBy: null,
  steps: [],
  spend: { tokens: 0, costUsd: null, costSource: null },
  startedAt: '2026-12-10T09:00:00.000Z',
  finishedAt: '2026-12-10T09:01:00.000Z',
});

const usage: WorkflowUsage = {
  total: { count: 3, lastAt: '2026-12-10T09:00:00.000Z', tokens: 10, costUsd: null },
  sources: [{ source: 'schedule', count: 3, lastAt: null, tokens: 10, costUsd: null }],
  chats: [],
};

function view(extra: Partial<Parameters<typeof WorkflowViewBody>[0]> = {}) {
  const handlers = {
    onBack: vi.fn(),
    onEdit: vi.fn(),
    onRun: vi.fn(),
    onOpenRun: vi.fn(),
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(setupKey, {
    providers: [
      { id: 'claude', name: 'Claude', connection: { method: 'cli' } },
      { id: 'codex', name: 'Codex', connection: null },
    ],
  });
  client.setQueryData(customAgentsKey, []);
  render(
    <QueryClientProvider client={client}>
      <WorkflowViewBody
        workflow={workflow}
        problems={0}
        sparks={sparks}
        sparkById={sparkById}
        schedule={workflowScheduleSchema.parse({
          enabled: true,
          every: 1,
          unit: 'days',
          from: '09:00',
          anchor: '2026-12-01',
          projectId: null,
        })}
        triggers={workflowTriggersSchema.parse({ pullRequest: true })}
        usage={usage}
        usedIn={[{ id: 'nightly', name: 'Nightly' }]}
        otherNames={[]}
        runs={[run('7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c11', 'failed')]}
        running={false}
        runError={null}
        now={new Date('2026-12-10T10:00:00.000Z').getTime()}
        {...handlers}
        {...extra}
      />
    </QueryClientProvider>,
  );
  return handlers;
}

describe('the read-only workflow view', () => {
  it('shows the steps, when it runs, where it is used and its recent runs', async () => {
    view();
    const region = screen.getByRole('region', { name: 'Workflow Release check' });

    expect(within(region).getByRole('heading', { name: 'Release check' })).toBeTruthy();
    expect(await within(region).findByRole('img', { name: 'Steps of Release check' })).toBeTruthy();
    const steps = within(region).getByRole('list', { name: 'Steps' });
    expect(steps.textContent).toContain('Pip');
    expect(steps.textContent).toContain('Run the suite and name what fails.');
    expect(steps.textContent).toContain('Starts first · If it fails, the workflow stops');
    expect(steps.textContent).toContain('After Pip · If it fails, the workflow continues');
    expect(steps.textContent).toContain('No extra instructions');
    const when = within(region).getByRole('list', { name: 'When it runs' });
    expect(when.textContent).toContain('Schedule: Every day');
    expect(when.textContent).toContain('Trigger: Pull request opens');
    expect(region.textContent).toContain('on a schedule and when a pull request opens or updates');
    const used = within(region).getByRole('list', { name: 'Where it is used' });
    expect(used.textContent).toContain('A step of Nightly.');
    expect(used.textContent).toContain('Run 3 times');
    expect(used.textContent).toContain('Schedule: 3 times');
    const recent = within(region).getByRole('list', { name: 'Recent runs' });
    expect(recent.textContent).toContain('Schedule');
    expect(recent.textContent).toContain('Failed');
  });

  it('has nothing that changes the workflow', () => {
    view();
    const region = screen.getByRole('region', { name: 'Workflow Release check' });

    expect(within(region).queryAllByRole('textbox')).toEqual([]);
    expect(within(region).queryAllByRole('checkbox')).toEqual([]);
    expect(within(region).queryAllByRole('switch')).toEqual([]);
    expect(
      within(region)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual([
      'Workflows',
      'Edit',
      'Run',
      'Expand all',
      expect.stringMatching(/^Pip\. Starts first/),
      expect.stringMatching(/^Wren\. After Pip/),
      'View history',
      expect.stringMatching(/^Open the run from /),
    ]);
  });

  it('starts on Back, and Esc goes back to the list', () => {
    const handlers = view();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Workflows' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    expect(handlers.onBack).toHaveBeenCalledOnce();
  });

  it('opens the editor, starts a run and opens a recent run', () => {
    const handlers = view();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    fireEvent.click(screen.getByRole('button', { name: /^Open the run from / }));

    expect(handlers.onEdit).toHaveBeenCalledOnce();
    expect(handlers.onRun).toHaveBeenCalledOnce();
    expect(handlers.onOpenRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c11' }),
    );
  });

  it('keeps Run off while the workflow has problems, and says a workflow that only you start', () => {
    view({ problems: 2, schedule: null, triggers: null, runs: [], usage: undefined, usedIn: [] });

    expect(screen.getByRole('button', { name: 'Run' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('status').textContent).toContain('2 problems');
    expect(
      screen.getByText('Only when you start it. It has no schedule and no triggers.'),
    ).toBeTruthy();
    expect(screen.getByText('No other workflow uses it.')).toBeTruthy();
    expect(screen.getByText('Not run yet. Runs show here, newest first.')).toBeTruthy();
  });

  it('shows each step’s agent with where it comes from, and an agent that isn’t set up', () => {
    const overridden = workflowSchema.parse({
      ...workflow,
      agent: { provider: 'claude', model: 'haiku' },
      steps: [{ ...workflow.steps[0], agent: { provider: 'codex' } }, workflow.steps[1]],
    });
    view({ workflow: overridden });
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));

    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(steps.textContent).toContain('Codex · Mode from the chatStep override');
    expect(steps.textContent).toContain('Claude · Haiku · Mode from the chatWorkflow default');
    const problem = screen.getByText('Codex isn’t set up').closest('p')!;
    expect(problem.textContent).toContain('Steps that use it fail until it is.');
    expect(within(problem).getByRole('button', { name: 'Set it up' })).toBeTruthy();
  });
});
