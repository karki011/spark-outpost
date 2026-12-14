import { expect, test } from '@playwright/test';
import type { TeammateList, TeammateView } from '../../packages/contracts/src/index.ts';
import { addSpark } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { askBox, home } from './home-kit.ts';
import { PRODUCTION } from './perf-probe.ts';

test.use({ trace: 'off' });

const SPARKS = 50;
const RUNNING = 10;
const TASK_LIMIT_MS = 50;

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function crowd(seed: TeammateView): TeammateView[] {
  return Array.from({ length: SPARKS }, (_, index) => {
    const busy = index < RUNNING;
    return {
      ...seed,
      id: uuid(9000 + index),
      name: `Spark ${String(index + 1).padStart(2, '0')}`,
      state: busy ? 'working' : 'idle',
      running: busy ? 1 : 0,
      workingIn: busy
        ? [
            {
              kind: 'job',
              conversationId: uuid(8000 + index),
              conversationTitle: `Job ${index + 1}`,
              projectName: 'spark-outpost',
              runId: uuid(7000 + index),
              workflowName: null,
            },
          ]
        : [],
    } as TeammateView;
  });
}

test('Home with 50 Sparks and 10 running jobs has no task over 50 ms', async ({ page }) => {
  test.skip(!PRODUCTION, 'Task timings only mean something on a production build');
  await page.goto('/');
  const seedId = await addSpark(page, { name: 'Seed', role: 'Template' });
  await page.route('**/api/teammates', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as TeammateList;
    const seed = list.teammates.find((spark) => spark.id === seedId)!;
    await route.fulfill({ response, json: { ...list, teammates: crowd(seed) } });
  });
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: /^Camps/ })
    .click();
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
  await page.evaluate(() => {
    const scope = window as unknown as { longTasks: number[] };
    scope.longTasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) scope.longTasks.push(Math.round(entry.duration));
    }).observe({ type: 'longtask' });
  });

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: /^Home/ })
    .click();
  await expect(home(page).getByRole('button', { name: /^Spark 01: Working/ })).toBeVisible();
  await expect(
    home(page).getByRole('list', { name: 'Working now' }).getByRole('listitem'),
  ).toHaveCount(RUNNING);
  await askBox(page).pressSequentially('typing while fifty Sparks are listed', { delay: 10 });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));

  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > TASK_LIMIT_MS)).toEqual([]);
});
