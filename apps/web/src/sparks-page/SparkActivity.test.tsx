// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { SparkRequestedBy, SparkUsage, WorkflowRun } from '@spark-outpost/contracts';
import { SparkActivity } from './SparkActivity.tsx';
import {
  activity,
  fakeServer,
  schedule,
  sparkView,
  usage,
  workflowRun,
} from './spark-test-support.ts';

const routes = vi.hoisted(() => ({ runs: [] as string[] }));

vi.mock('../crew-flows/run-route.ts', () => ({
  openWorkflowRun: (runId: string) => routes.runs.push(runId),
}));

const pip = sparkView('Pip');
const CHECK = { id: 'pip-check', name: 'Pip check', steps: [1], stepCount: 1 };

interface Served {
  usage?: SparkUsage;
  schedules?: unknown[];
  quiet?: boolean;
  runs?: WorkflowRun[];
}

function serve({ usage: used = usage(), schedules = [], quiet = true, runs = [] }: Served) {
  return fakeServer({
    [`GET /api/teammates/${pip.id}/usage`]: used,
    'GET /api/workflow-schedules': { schedules },
    'GET /api/workflow-triggers': {
      triggers: [{ workflowId: CHECK.id, triggers: { quietWhenClean: quiet } }],
    },
    [`GET /api/workflows/${CHECK.id}/runs`]: { runs },
    [`POST /api/workflows/${CHECK.id}/runs`]: workflowRun(9, {
      status: 'running',
      source: 'manual',
    }),
  });
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparkActivity spark={pip} />
    </QueryClientProvider>,
  );
}

const recent = () => screen.findByRole('region', { name: 'Recent activity' });
const checks = () => screen.findByRole('region', { name: 'Checks' });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  routes.runs.length = 0;
});

it('each recent row says who asked and which agent and model ran it', async () => {
  const asked: [SparkRequestedBy, string][] = [
    ['user', 'Asked by you · Claude · Sonnet 4.5'],
    ['agent', 'Asked by a chat’s agent · Claude · Sonnet 4.5'],
    ['assistant', 'Asked by Ask Spark · Claude · Sonnet 4.5'],
    ['workflow', 'Asked by a workflow · Claude · Sonnet 4.5'],
    ['trigger', 'Asked by a trigger · Claude · Sonnet 4.5'],
    ['schedule', 'Asked by a schedule · Claude · Sonnet 4.5'],
  ];
  serve({
    usage: usage({
      recent: asked.map(([requestedBy], index) =>
        activity(index, { title: `Job by ${requestedBy}`, requestedBy }),
      ),
    }),
  });
  show();

  const region = await recent();
  for (const [requestedBy, line] of asked) {
    const row = within(region).getByText(`Job by ${requestedBy}`).closest('li')!;
    expect(within(row).getByText(line)).toBeTruthy();
  }
});

it('a row with no model names the agent’s default, and one on another agent names that agent', async () => {
  serve({
    usage: usage({
      recent: [
        activity(1, { title: 'Default model job', model: null }),
        activity(2, { title: 'Codex step', kind: 'step', provider: 'codex', model: 'gpt-5-codex' }),
      ],
    }),
  });
  show();

  const region = await recent();
  const plain = within(region).getByText('Default model job').closest('li')!;
  const codex = within(region).getByText('Codex step').closest('li')!;
  expect(within(plain).getByText('Asked by you · Claude · Default model')).toBeTruthy();
  expect(within(codex).getByText('Asked by you · Codex · 5 Codex')).toBeTruthy();
});

it('shows no Checks section for a Spark with no schedule', async () => {
  serve({ usage: usage({ workflows: [CHECK] }) });
  show();

  await recent();
  expect(screen.queryByRole('region', { name: 'Checks' })).toBeNull();
});

it('a scheduled check shows its schedule, its next time and a clean last result', async () => {
  serve({
    usage: usage({ workflows: [CHECK] }),
    schedules: [{ workflowId: CHECK.id, schedule: schedule() }],
    runs: [workflowRun(1)],
  });
  show();

  const region = await checks();
  expect(within(region).getByText(/^Every 2 hours · Next · /)).toBeTruthy();
  const last = await within(region).findByRole('button', {
    name: /^Open the last run of Pip check: Nothing found, /,
  });
  fireEvent.click(last);
  expect(routes.runs).toEqual([workflowRun(1).id]);
});

it('a check that reported to its chat, failed or is switched off says so', async () => {
  const server = serve({
    usage: usage({ workflows: [CHECK] }),
    schedules: [{ workflowId: CHECK.id, schedule: schedule({ enabled: false }) }],
    runs: [workflowRun(1, { reportMessageId: workflowRun(7).id })],
  });
  show();

  const region = await checks();
  expect(within(region).getByText('Every 2 hours · Schedule is off')).toBeTruthy();
  expect(await within(region).findByText('Found something')).toBeTruthy();

  server.routes.set(`GET /api/workflows/${CHECK.id}/runs`, {
    runs: [workflowRun(2, { status: 'failed' })],
  });
  cleanup();
  show();
  expect(await within(await checks()).findByText('Failed')).toBeTruthy();
});

it('a check that has not run says so, and Check now starts a run in the schedule’s camp', async () => {
  const projectId = workflowRun(50).id;
  const server = serve({
    usage: usage({ workflows: [CHECK] }),
    schedules: [
      { workflowId: CHECK.id, schedule: schedule({ projectId, message: 'Look at open PRs' }) },
    ],
  });
  const sent: unknown[] = [];
  server.routes.set(`POST /api/workflows/${CHECK.id}/runs`, (init: RequestInit | undefined) => {
    sent.push(JSON.parse(String(init?.body)));
    return workflowRun(9, { status: 'running', source: 'manual' });
  });
  show();

  const region = await checks();
  expect(await within(region).findByText('Not run yet')).toBeTruthy();
  server.routes.set(`GET /api/workflows/${CHECK.id}/runs`, {
    runs: [workflowRun(9, { status: 'running', source: 'manual', finishedAt: null })],
  });
  fireEvent.click(within(region).getByRole('button', { name: 'Check now: Pip check' }));

  expect(await within(region).findByText('Running')).toBeTruthy();
  expect(sent).toEqual([{ projectId, message: 'Look at open PRs' }]);
  await waitFor(() =>
    expect(
      (within(region).getByRole('button', { name: 'Check now: Pip check' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true),
  );
});

it('a check that could not start says why', async () => {
  const server = serve({
    usage: usage({ workflows: [CHECK] }),
    schedules: [{ workflowId: CHECK.id, schedule: schedule() }],
  });
  server.routes.delete(`POST /api/workflows/${CHECK.id}/runs`);
  show();

  const region = await checks();
  await within(region).findByText('Not run yet');
  fireEvent.click(within(region).getByRole('button', { name: 'Check now: Pip check' }));

  expect((await within(region).findByRole('alert')).textContent).toContain(
    'Couldn’t start the check. Not in this test',
  );
});
