import { expect, test, type Page } from '@playwright/test';
import type {
  SparkUsage,
  TeammateList,
  TeammateView,
  TeammateWork,
  WorkflowRun,
} from '../../packages/contracts/src/index.ts';
import { addSpark, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { PRODUCTION, startProbe, takeProbe, writeReport } from './perf-probe.ts';

test.use({ trace: 'off' });

const SPARKS = 50;
const CHECKS = 8;
const RUNS_PER_CHECK = 30;
const TASK_MS = PRODUCTION ? 50 : 400;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sparkName = (n: number) => `Perf ${String(n).padStart(2, '0')}`;
const checkId = (n: number) => `perf-check-${n}`;

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

function place(n: number, kind: TeammateWork['kind']): TeammateWork {
  return {
    runId: id(1000 + n),
    conversationId: id(2000 + n),
    conversationTitle: `Running job ${n}`,
    projectName: 'spark-outpost',
    workflowName: kind === 'chat' ? null : `Check ${n}`,
    kind,
  };
}

function liveState(index: number): Partial<TeammateView> {
  if (index === 0) {
    const workingIn = [place(1, 'chat'), place(2, 'step'), place(3, 'check'), place(4, 'job')];
    return { state: 'needs_you', needsYou: 3, running: 4, workingIn };
  }
  if (index <= 6) return { state: 'working', running: 1, workingIn: [place(10 + index, 'chat')] };
  if (index <= 10) return { state: 'needs_you', needsYou: 2 };
  return {};
}

function runsOf(check: number): WorkflowRun[] {
  const now = Date.now();
  return Array.from({ length: RUNS_PER_CHECK }, (_, n) => ({
    id: id(100_000 + check * 100 + n),
    workflowId: checkId(check),
    workflowName: `Check ${check}`,
    kind: 'run' as const,
    source: n % 3 === 0 ? ('mention' as const) : ('schedule' as const),
    status: n === 1 && check === 0 ? ('running' as const) : ('succeeded' as const),
    conversationId: id(3000 + check),
    pull: null,
    runId: null,
    reportMessageId: n % 4 === 0 ? id(200_000 + n) : null,
    stoppedBy: null,
    steps: [],
    spend: { tokens: 1200, costUsd: null, costSource: null },
    startedAt: new Date(now - (n + 1) * 3_600_000).toISOString(),
    finishedAt: new Date(now - (n + 1) * 3_600_000 + 60_000).toISOString(),
  }));
}

function recentRows(): SparkUsage['recent'] {
  return Array.from({ length: 20 }, (_, n) => ({
    id: id(5000 + n),
    kind: n % 2 === 0 ? ('job' as const) : ('step' as const),
    conversationId: id(2000 + n),
    title: `Past job ${n}`,
    workflowName: n % 2 === 0 ? null : `Check ${n % CHECKS}`,
    status: 'succeeded' as const,
    at: new Date(Date.now() - n * 900_000).toISOString(),
    tokens: 18_400,
    costUsd: 0.21,
    requestedBy: n % 2 === 0 ? ('agent' as const) : ('schedule' as const),
    provider: 'claude' as const,
    model: 'sonnet',
  }));
}

async function serveBusyCrew(page: Page, ids: readonly string[]) {
  const order = new Map(ids.map((sparkId, index) => [sparkId, index]));
  await page.route('**/api/teammates', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as TeammateList;
    const teammates = list.teammates.map((spark) => ({
      ...spark,
      ...liveState(order.get(spark.id) ?? SPARKS),
    }));
    await route.fulfill({ response, json: { ...list, teammates } });
  });
  const workflows = Array.from({ length: CHECKS }, (_, n) => ({
    id: checkId(n),
    name: `Check ${n}`,
    steps: [1],
    stepCount: 1,
  }));
  await page.route('**/api/teammates/*/usage', async (route) => {
    const response = await route.fetch();
    const usage = (await response.json()) as SparkUsage;
    await route.fulfill({ response, json: { ...usage, workflows, recent: recentRows() } });
  });
  const schedule = {
    enabled: true,
    every: 2,
    unit: 'hours',
    days: [],
    from: '00:00',
    to: null,
    anchor: '2026-12-01',
    projectId: null,
    message: '',
    missed: 'skip',
  };
  await page.route('**/api/workflow-schedules', (route) =>
    route.fulfill({
      json: { schedules: workflows.map((workflow) => ({ workflowId: workflow.id, schedule })) },
    }),
  );
  await page.route('**/api/workflow-triggers', (route) =>
    route.fulfill({
      json: {
        triggers: workflows.map((workflow) => ({
          workflowId: workflow.id,
          triggers: { quietWhenClean: true },
        })),
      },
    }),
  );
  let runRequests = 0;
  await page.route('**/api/workflows/*/runs', (route) => {
    runRequests += 1;
    const workflowId = new URL(route.request().url()).pathname.split('/').at(-2)!;
    return route.fulfill({ json: { runs: runsOf(Number(workflowId.split('-').at(-1))) } });
  });
  return { runRequests: () => runRequests };
}

async function fakeAppEvents(page: Page) {
  await page.addInitScript(() => {
    const Real = window.EventSource;
    const live: { onmessage: ((message: { data: string }) => void) | null }[] = [];
    class LiveEvents {
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((message: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        live.push(this);
        setTimeout(() => this.onopen?.(), 0);
      }
      close() {
        this.readyState = 2;
      }
    }
    const pick = function (url: string | URL, init?: EventSourceInit) {
      return String(url) === '/api/events' ? new LiveEvents() : new Real(url, init);
    };
    Object.assign(pick, { CONNECTING: 0, OPEN: 1, CLOSED: 2 });
    Object.assign(window, {
      EventSource: pick,
      sendAppEvent: (event: unknown) =>
        live.forEach((source) => source.onmessage?.({ data: JSON.stringify(event) })),
    });
  });
}

async function liveBurst(page: Page) {
  await page.evaluate(async () => {
    const send = (window as unknown as { sendAppEvent: (event: unknown) => void }).sendAppEvent;
    for (let n = 0; n < 10; n += 1) {
      send({ kind: 'workflow_run', conversationId: null, runId: null });
      send({ kind: 'teammate', conversationId: null, runId: null });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  });
}

test('switching Sparks and typing stay smooth with 50 Sparks, 10 running jobs and 8 checks', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const ids: string[] = [];
  for (let n = 0; n < SPARKS; n += 1) {
    ids.push(await addSpark(page, { name: sparkName(n), role: 'Code reviewer' }));
  }
  const served = await serveBusyCrew(page, ids);
  await fakeAppEvents(page);
  await openSparksPage(page);
  const main = page.locator('main.sparks');
  const card = (n: number) =>
    main.getByRole('button', { name: new RegExp(`^Open ${sparkName(n)}\\.`) });
  await expect(card(SPARKS - 1)).toBeVisible();
  await page.waitForTimeout(1_000);
  await startProbe(page);

  for (const n of [0, 1, 7, 0, 30, 0]) {
    await card(n).click();
    await expect(page.getByRole('heading', { level: 1, name: sparkName(n) })).toBeVisible();
    await page.getByRole('tab', { name: /^Activity/ }).click();
    const checks = page.getByRole('region', { name: 'Checks' });
    await expect(checks.getByRole('button', { name: /^Check now: / })).toHaveCount(CHECKS);
    await expect(checks.getByRole('button', { name: /^Open the last run of / })).toHaveCount(
      CHECKS,
    );
    await page.getByRole('button', { name: 'All Sparks' }).click();
    await expect(card(n)).toBeFocused();
  }
  const switching = await takeProbe(page);

  await card(0).click();
  await expect(page.getByRole('tab', { name: /^Activity/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const before = served.runRequests();
  await liveBurst(page);
  const refetched = served.runRequests() - before;
  const liveOnActivity = await takeProbe(page);

  await page.getByRole('tab', { name: 'Setup' }).click();
  const name = page.getByRole('tabpanel', { name: 'Setup' }).getByRole('textbox', { name: 'Name' });
  await name.click();
  const burst = liveBurst(page);
  await name.pressSequentially(' reviews the release branch', { delay: 25 });
  await burst;
  await expect(name).toHaveValue(`${sparkName(0)} reviews the release branch`);
  const typing = await takeProbe(page);

  const numbers = {
    sparks: SPARKS,
    checks: CHECKS,
    runsPerCheck: RUNS_PER_CHECK,
    runRefetchesInBurst: refetched,
    switching,
    liveOnActivity,
    typing,
  };
  writeReport('spark-page', numbers);
  test.info().annotations.push({ type: 'spark-page', description: JSON.stringify(numbers) });
  console.log(`spark-page perf ${JSON.stringify(numbers)}`);

  for (const phase of [switching, liveOnActivity, typing]) {
    expect(phase.longTasks.filter((duration) => duration > TASK_MS)).toEqual([]);
  }
});
