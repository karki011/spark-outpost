// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { SparkChecks } from './SparkChecks.tsx';
import { fakeServer, schedule, sparkView, usage, workflowRun } from './spark-test-support.ts';

vi.mock('../crew-flows/run-route.ts', () => ({ openWorkflowRun: vi.fn() }));

const pip = sparkView('Pip');
const CHECK = { id: 'pip-check', name: 'Pip check', steps: [1], stepCount: 1 };
const RUNS = `GET /api/workflows/${CHECK.id}/runs`;
const START = `POST /api/workflows/${CHECK.id}/runs`;
const TRIGGERS = 'GET /api/workflow-triggers';
const SCHEDULES = 'GET /api/workflow-schedules';
const NOW = Date.parse('2026-12-13T12:00:00Z');
const REPORT = workflowRun(70).id;

function serve(runs: WorkflowRun[], quiet = true) {
  return fakeServer({
    [`GET /api/teammates/${pip.id}/usage`]: usage({ workflows: [CHECK] }),
    [SCHEDULES]: { schedules: [{ workflowId: CHECK.id, schedule: schedule() }] },
    [TRIGGERS]: { triggers: [{ workflowId: CHECK.id, triggers: { quietWhenClean: quiet } }] },
    [RUNS]: { runs },
    [START]: workflowRun(9, { status: 'running', source: 'manual', finishedAt: null }),
  });
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparkChecks sparkId={pip.id} name={pip.name} now={NOW} />
    </QueryClientProvider>,
  );
}

const region = () => screen.findByRole('region', { name: 'Checks' });
const lastResult = async () =>
  within(await region()).findByRole('button', { name: /^Open the last run of Pip check: / });
const checkNow = async () =>
  within(await region()).getByRole<HTMLButtonElement>('button', { name: 'Check now: Pip check' });
const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

function held<T>(value: T) {
  let release = () => {};
  const reply = new Promise<T>((resolve) => {
    release = () => resolve(value);
  });
  return { reply, release };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('a later @mention run does not hide a failed scheduled check', async () => {
  serve([
    workflowRun(2, { source: 'mention', startedAt: '2026-12-13T11:00:00.000Z' }),
    workflowRun(1, { status: 'failed' }),
  ]);
  show();

  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Failed, /);
});

it('a run from a trigger or an agent is not the check’s last result', async () => {
  serve([
    workflowRun(3, { source: 'trigger', reportMessageId: REPORT }),
    workflowRun(2, { source: 'agent', reportMessageId: REPORT }),
    workflowRun(1),
  ]);
  show();

  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Nothing found, /);
});

it('a check with quiet reporting off says Done, whether or not it reported', async () => {
  serve([workflowRun(1, { source: 'manual', reportMessageId: REPORT })], false);
  show();

  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Done, /);
});

it('a check with only runs from elsewhere has not run yet', async () => {
  serve([workflowRun(2, { source: 'mention' })]);
  show();

  expect(await within(await region()).findByText('Not run yet')).toBeTruthy();
});

it('the last result waits for the quiet setting instead of guessing', async () => {
  const triggers = held({
    triggers: [{ workflowId: CHECK.id, triggers: { quietWhenClean: true } }],
  });
  const server = serve([workflowRun(1)]);
  server.routes.set(TRIGGERS, () => triggers.reply);
  show();

  await waitFor(() => expect(server.count('/api/workflow-schedules')).toBe(1));
  await pause();
  expect(screen.queryByText('Done')).toBeNull();
  expect(screen.queryByText('Nothing found')).toBeNull();

  triggers.release();
  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Nothing found, /);
});

it('a quiet setting that could not be read gives Done, not a guess', async () => {
  const server = serve([workflowRun(1, { reportMessageId: REPORT })]);
  server.routes.delete(TRIGGERS);
  show();

  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Done, /);
});

it('Found something is marked for attention, not as a success', async () => {
  serve([workflowRun(1, { reportMessageId: REPORT })]);
  show();

  const state = (await lastResult()).querySelector('.wf-state')!;
  expect(state.textContent).toBe('Found something');
  expect(state.getAttribute('data-state')).toBe('found');
  expect(state.querySelector('svg')).not.toBeNull();
});

it('Check now stays off while an older check still runs behind a newer finished one', async () => {
  const server = serve([
    workflowRun(2, { source: 'manual', startedAt: '2026-12-13T11:00:00.000Z' }),
    workflowRun(1, { status: 'running', finishedAt: null }),
  ]);
  show();

  await lastResult();
  const button = await checkNow();
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  await pause();
  expect(server.count(/^POST /)).toBe(0);
});

it('Check now stays off until the first status arrives', async () => {
  const runs = held({ runs: [] });
  const server = serve([]);
  server.routes.set(RUNS, () => runs.reply);
  show();

  const button = await checkNow();
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  await pause();
  expect(server.count(/^POST /)).toBe(0);

  runs.release();
  await waitFor(async () => expect((await checkNow()).disabled).toBe(false));
});

it('a double click starts one check, and the button stays off until that run shows', async () => {
  const refetch = held({ runs: [] });
  const server = serve([]);
  show();
  await within(await region()).findByText('Not run yet');
  server.routes.set(RUNS, () => refetch.reply);

  const button = await checkNow();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(server.count(/^GET .*\/runs$/)).toBe(2));
  expect(server.count(/^POST /)).toBe(1);
  expect((await checkNow()).disabled).toBe(true);

  refetch.release();
  await pause();
  expect((await checkNow()).disabled).toBe(true);
  fireEvent.click(await checkNow());
  await pause();
  expect(server.count(/^POST /)).toBe(1);
});

it('Check now comes back once the started run has shown, even after it leaves the list', async () => {
  const server = serve([]);
  show();
  await within(await region()).findByText('Not run yet');
  server.routes.set(RUNS, { runs: [workflowRun(9, { source: 'manual' })] });

  fireEvent.click(await checkNow());
  await waitFor(async () => expect((await checkNow()).disabled).toBe(false));

  const seen = server.count(/^GET .*\/runs$/);
  server.routes.set(RUNS, { runs: [] });
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await waitFor(() => expect(server.count(/^GET .*\/runs$/)).toBeGreaterThan(seen));
  await within(await region()).findByText('Not run yet');
  expect((await checkNow()).disabled).toBe(false);
  focusManager.setFocused(undefined);
});

it('a last result that could not load says so, keeps Check now off and loads on Try again', async () => {
  const server = serve([workflowRun(1)]);
  server.routes.delete(RUNS);
  show();

  const row = await region();
  expect(await within(row).findByText('Couldn’t load the last result.')).toBeTruthy();
  expect(within(row).queryByText('Not run yet')).toBeNull();
  const button = await checkNow();
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  await pause();
  expect(server.count(/^POST /)).toBe(0);

  server.routes.set(RUNS, { runs: [workflowRun(1)] });
  fireEvent.click(
    within(row).getByRole('button', { name: 'Try loading the last result of Pip check again' }),
  );
  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Nothing found, /);
  expect((await checkNow()).disabled).toBe(false);
});

it('checks that could not load say so, and load on Try again', async () => {
  const server = serve([workflowRun(1)]);
  const schedules = server.routes.get(SCHEDULES);
  server.routes.delete(SCHEDULES);
  show();

  const section = await region();
  expect((await within(section).findByRole('alert')).textContent).toContain(
    'Couldn’t load this Spark’s checks. Not in this test',
  );

  server.routes.set(SCHEDULES, schedules);
  fireEvent.click(within(section).getByRole('button', { name: 'Try loading the checks again' }));
  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Nothing found, /);
});

it('a failed usage request says the checks could not load, and Try again asks for it again', async () => {
  const USAGE = `GET /api/teammates/${pip.id}/usage`;
  const server = serve([workflowRun(1)]);
  const used = server.routes.get(USAGE);
  server.routes.delete(USAGE);
  show();

  const section = await region();
  expect((await within(section).findByRole('alert')).textContent).toContain(
    'Couldn’t load this Spark’s checks. Not in this test',
  );
  const asked = server.count(USAGE.slice(4));

  server.routes.set(USAGE, used);
  fireEvent.click(within(section).getByRole('button', { name: 'Try loading the checks again' }));
  expect((await lastResult()).getAttribute('aria-label')).toMatch(/: Nothing found, /);
  expect(server.count(USAGE.slice(4))).toBeGreaterThan(asked);
});

it('a Spark no workflow uses shows no Checks section, even when schedules could not load', async () => {
  const server = serve([]);
  server.routes.set(`GET /api/teammates/${pip.id}/usage`, usage());
  server.routes.delete(SCHEDULES);
  show();

  await waitFor(() => expect(server.count(SCHEDULES.slice(4))).toBeGreaterThan(0));
  await pause();
  expect(screen.queryByRole('region', { name: 'Checks' })).toBeNull();
});
