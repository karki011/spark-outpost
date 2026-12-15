// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeammateView, WorkflowRun } from '@spark-outpost/contracts';
import { SparkChecks } from './SparkChecks.tsx';
import { SparkCard } from './SparkCard.tsx';
import { SparkWho } from './SparkWho.tsx';
import { chipLine, statusLine } from './spark-live-model.ts';
import { fakeServer, schedule, sparkView, usage, workflowRun } from './spark-test-support.ts';

vi.mock('../crew-flows/run-route.ts', () => ({ openWorkflowRun: vi.fn() }));

const NOW = Date.parse('2026-12-13T12:00:00Z');
const CHECK = { id: 'pip-check', name: 'Pip check', steps: [1], stepCount: 1 };
const OTHER = { id: 'pip-evening', name: 'Evening check', steps: [1], stepCount: 1 };
const START = `POST /api/workflows/${CHECK.id}/runs`;

function serve(spark: TeammateView, workflows: (typeof CHECK)[], runs: WorkflowRun[] = []) {
  const routes: Record<string, unknown> = {
    [`GET /api/teammates/${spark.id}/usage`]: usage({ workflows }),
    'GET /api/workflow-schedules': {
      schedules: workflows.map((workflow) => ({ workflowId: workflow.id, schedule: schedule() })),
    },
    'GET /api/workflow-triggers': {
      triggers: workflows.map((workflow) => ({
        workflowId: workflow.id,
        triggers: { quietWhenClean: true },
      })),
    },
    [START]: workflowRun(9, { status: 'running', source: 'manual', finishedAt: null }),
  };
  for (const workflow of workflows) routes[`GET /api/workflows/${workflow.id}/runs`] = { runs };
  return fakeServer(routes);
}

function show(spark: TeammateView, withChecks = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparkWho spark={spark} titleId="who" now={NOW} menu={<button type="button">More</button>} />
      {withChecks && <SparkChecks sparkId={spark.id} name={spark.name} now={NOW} />}
    </QueryClientProvider>,
  );
  return screen.getByRole('complementary', { name: spark.name });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('names the Spark, its role and agent, its state as a word, and what it says', () => {
  const spark = sparkView('Pip', { role: 'Code reviewer' });
  serve(spark, []);
  const who = show(spark);

  expect(within(who).getByRole('heading', { level: 1, name: 'Pip' })).toBeTruthy();
  expect(within(who).getByText('Code reviewer · Default agent')).toBeTruthy();
  expect(within(who).getByText('Idle')).toBeTruthy();
  expect(within(who).getByText('Nothing running.')).toBeTruthy();
  expect(who.querySelector('.tm-face')?.getAttribute('aria-hidden')).toBe('true');
});

it('has one primary button, Talk to, and no Check now without a scheduled check', async () => {
  const spark = sparkView('Pip');
  const server = serve(spark, []);
  const who = show(spark);

  await waitFor(() => expect(server.count(/\/usage$/)).toBe(1));
  const primary = [...who.querySelectorAll('.btn.primary')].map((button) => button.textContent);
  expect(primary).toEqual(['Talk to Pip']);
  expect(within(who).queryByRole('button', { name: /^Check now/ })).toBeNull();
});

it('offers Check now as a secondary button when the Spark has one scheduled check', async () => {
  const spark = sparkView('Pip');
  const server = serve(spark, [CHECK], [workflowRun(1)]);
  const who = show(spark);

  const check = await within(who).findByRole<HTMLButtonElement>('button', {
    name: 'Check now: Pip check',
  });
  expect(check.classList.contains('primary')).toBe(false);
  await waitFor(() => expect(check.disabled).toBe(false));

  fireEvent.click(check);
  fireEvent.click(check);

  await waitFor(() => expect(server.count(/^POST /)).toBe(1));
  expect(check.disabled).toBe(true);
});

it('shares a started check with the Checks list, so it can’t be started twice', async () => {
  const spark = sparkView('Pip');
  const server = serve(spark, [CHECK], [workflowRun(1)]);
  const who = show(spark, true);
  const checks = await screen.findByRole('region', { name: 'Checks' });
  const inList = await within(checks).findByRole<HTMLButtonElement>('button', {
    name: 'Check now: Pip check',
  });
  const inWho = await within(who).findByRole<HTMLButtonElement>('button', {
    name: 'Check now: Pip check',
  });
  await waitFor(() => expect(inWho.disabled).toBe(false));

  fireEvent.click(inWho);
  fireEvent.click(inList);

  await waitFor(() => expect(inList.disabled).toBe(true));
  expect(inWho.disabled).toBe(true);
  expect(server.count(/^POST /)).toBe(1);
});

it('a retry that starts the check from one Check now clears the other’s error', async () => {
  const spark = sparkView('Pip');
  const server = serve(spark, [CHECK], [workflowRun(1)]);
  const started = server.routes.get(START);
  server.routes.set(START, () => {
    server.routes.set(START, started);
    throw new Error('offline');
  });
  const who = show(spark, true);
  const checks = await screen.findByRole('region', { name: 'Checks' });
  const named = { name: 'Check now: Pip check' };
  const inList = await within(checks).findByRole<HTMLButtonElement>('button', named);
  const inWho = await within(who).findByRole<HTMLButtonElement>('button', named);
  await waitFor(() => expect(inWho.disabled).toBe(false));

  fireEvent.click(inWho);
  expect(await within(who).findByText(/Couldn’t start the check/)).toBeTruthy();
  expect(await within(checks).findByText(/Couldn’t start the check/)).toBeTruthy();
  await waitFor(() => expect(inList.disabled).toBe(false));
  fireEvent.click(inList);

  await waitFor(() => expect(server.count(/^POST /)).toBe(2));
  await waitFor(() => expect(within(who).queryByText(/Couldn’t start the check/)).toBeNull());
  expect(within(checks).queryByText(/Couldn’t start the check/)).toBeNull();
});

it('leaves Check now to the Checks list when the Spark has several checks', async () => {
  const spark = sparkView('Pip');
  const server = serve(spark, [CHECK, OTHER], [workflowRun(1)]);
  const who = show(spark);

  await waitFor(() => expect(server.count('/api/workflow-triggers')).toBe(1));
  await waitFor(() => expect(server.count(/\/usage$/)).toBe(1));
  expect(within(who).queryByRole('button', { name: /^Check now/ })).toBeNull();
});

it('reads “found something” beside the state word and in its own words', () => {
  const spark = sparkView('Pip', { foundSomething: 1 });
  serve(spark, []);
  const who = show(spark);

  expect(within(who).getByText('Idle · found something')).toBeTruthy();
  expect(within(who).getByText('One of my checks found something.')).toBeTruthy();
  expect(who.querySelector<HTMLElement>('.tm-face')?.dataset.look).toBe('found');
  expect(who.querySelector('.tm-face-badge')?.textContent).toBe('1');
});

it('found something is a look, never a state: the loud states keep their own words', () => {
  const found = { foundSomething: 2 };
  expect(chipLine(sparkView('Pip', found))).toBe('Idle · found something');
  expect(chipLine(sparkView('Pip', { ...found, state: 'done' }))).toBe('Done · found something');
  expect(chipLine(sparkView('Pip', { ...found, state: 'needs_you', needsYou: 1 }))).toBe(
    'Needs you',
  );
  expect(chipLine(sparkView('Pip', { ...found, state: 'working', running: 1 }))).toBe('Working');
  expect(chipLine(sparkView('Pip', { ...found, state: 'failed' }))).toBe('Failed');
  expect(statusLine(sparkView('Pip', found), NOW)).toBe('2 of my checks found something.');
  expect(statusLine(sparkView('Pip', { ...found, state: 'failed' }), NOW)).toBe(
    'My last run failed.',
  );
});

it('the library shows reusable definitions and keeps activity on the detail page', () => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ul>
        <SparkCard
          spark={sparkView('Pip', { foundSomething: 1, instructions: 'Check the release.' })}
          workflows={2}
          onOpen={() => {}}
        />
        <SparkCard spark={sparkView('Wren')} workflows={2} onOpen={() => {}} />
      </ul>
    </QueryClientProvider>,
  );
  const pip = screen.getByRole('button', { name: /^Open Pip\./ });
  const wren = screen.getByRole('button', { name: /^Open Wren\./ });

  expect(pip.getAttribute('aria-label')).toContain('2 workflows');
  expect(within(pip).getByText('Check the release.')).toBeTruthy();
  expect(pip.querySelector('.tm-face-badge')).toBeNull();
  expect(pip.querySelector('.spk-state-pill')).toBeNull();
  expect(wren.querySelector('.spk-state-pill')).toBeNull();
  expect(wren.querySelector<HTMLElement>('.tm-face')?.dataset.look).toBe('idle');
});
