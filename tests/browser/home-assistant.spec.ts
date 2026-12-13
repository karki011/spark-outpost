import { expect, test, type Page } from '@playwright/test';
import type { TeammateList, TeammateView } from '../../packages/contracts/src/index.ts';
import { addSpark } from './crew-files-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { asPairedPhone } from './paired-phone.ts';
import { PRODUCTION } from './perf-probe.ts';

const SPARKS = 50;
const RUNNING = 10;
const TASK_LIMIT_MS = 50;

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

const home = (page: Page) => page.locator('main.page', { has: page.locator('#home-title') });
const strip = (page: Page) =>
  home(page).getByRole('navigation', { name: 'Your assistant and Sparks' });
const box = (page: Page) => home(page).getByRole('textbox', { name: 'Ask Spark' });
const rail = (page: Page) => page.getByRole('navigation', { name: 'Main' });

async function openHome(page: Page) {
  await page.goto('/');
  await rail(page).getByRole('button', { name: /^Home/ }).click();
  await expect(home(page)).toBeVisible();
}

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

test('the strip loads in one request and opens a Spark’s page', async ({ page }) => {
  await page.goto('/');
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await addSpark(page, { name: 'Wren', role: 'Release notes' });
  const requests: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' && pathname.startsWith('/api/teammates')) {
      requests.push(pathname);
    }
  });

  await openHome(page);

  await expect(strip(page).getByText('Ask Spark')).toBeVisible();
  await expect(strip(page).getByRole('button', { name: /^Pip: Idle/ })).toBeVisible();
  await expect(strip(page).getByRole('button', { name: /^Wren: Idle/ })).toBeVisible();
  expect([...new Set(requests)]).toEqual(['/api/teammates']);

  await rail(page)
    .getByRole('button', { name: /^Camps/ })
    .click();
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  requests.length = 0;
  await rail(page).getByRole('button', { name: /^Home/ }).click();
  await expect(strip(page).getByRole('button', { name: /^Wren: Idle/ })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(requests.length).toBeLessThanOrEqual(1);
  expect(requests.every((path) => path === '/api/teammates')).toBe(true);

  await strip(page)
    .getByRole('button', { name: /^Pip: Idle/ })
    .click();
  await expect(page.locator('main.sparks').getByRole('heading', { name: 'Pip' })).toBeVisible();
});

test('Home keeps the draft, the caret, the focus and the scroll across a visit to a Spark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 420 });
  await page.goto('/');
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await openHome(page);

  await box(page).fill('half a thought about retries');
  await box(page).evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(6, 6));
  await strip(page).getByRole('button', { name: /^Pip:/ }).click();
  await expect(page.locator('main.sparks')).toBeVisible();
  await rail(page).getByRole('button', { name: /^Home/ }).click();

  await expect(box(page)).toHaveValue('half a thought about retries');
  await expect(box(page)).toBeFocused();
  expect(await box(page).evaluate((field: HTMLTextAreaElement) => field.selectionStart)).toBe(6);

  const scroller = home(page).locator('.home');
  await scroller.evaluate((node) => {
    node.scrollTop = 90;
  });
  const kept = await scroller.evaluate((node) => node.scrollTop);
  expect(kept).toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate(() => document.querySelector('.home')?.scrollTop))
    .toBe(kept);
  await rail(page)
    .getByRole('button', { name: /^Camps/ })
    .click();
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
  await rail(page).getByRole('button', { name: /^Home/ }).click();
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(kept);
});

test('a live update adds a Spark without remounting the message box or moving the caret', async ({
  page,
}) => {
  await page.goto('/');
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await openHome(page);
  await box(page).fill('mid sentence');
  await box(page).evaluate((field: HTMLTextAreaElement) => {
    field.setSelectionRange(3, 3);
    field.dataset.probe = 'same-node';
  });
  await home(page).evaluate((node) => {
    node.dataset.probe = 'same-home';
  });

  await addSpark(page, { name: 'Wren', role: 'Release notes' });

  await expect(strip(page).getByRole('button', { name: /^Wren:/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(box(page)).toHaveAttribute('data-probe', 'same-node');
  await expect(home(page)).toHaveAttribute('data-probe', 'same-home');
  await expect(box(page)).toHaveValue('mid sentence');
  await expect(box(page)).toBeFocused();
  expect(await box(page).evaluate((field: HTMLTextAreaElement) => field.selectionStart)).toBe(3);
});

test('@Spark asks before handing off, starts one read-only job and adds no message of yours', async ({
  page,
}) => {
  await page.goto('/');
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await openHome(page);

  await box(page).fill('@Nobody look at the logs');
  await box(page).press('Enter');
  await expect(home(page).getByRole('alert')).toHaveText('No Spark called Nobody. Sparks: Pip.');

  await box(page).fill('@pip Review the retry change');
  await box(page).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm handoff' });
  await expect(dialog).toContainText('Ask Spark hands one job to Pip');
  await expect(dialog).toContainText('Review the retry change');
  await expect(dialog).toContainText('Read-only job');
  const db = openTestDb();
  try {
    const before = await db.query(`SELECT count(*)::int AS n FROM workflow_runs`);
    expect(before.rows[0].n).toBe(0);

    await dialog.getByRole('button', { name: 'Hand off' }).click();

    await expect(home(page).getByRole('status')).toContainText('Handed a read-only job to Pip');
    await expect(box(page)).toHaveValue('');
    const runs = await db.query(`SELECT source, edits FROM workflow_runs`);
    expect(runs.rows).toEqual([{ source: 'assistant', edits: false }]);
    const typed = await db.query(`SELECT count(*)::int AS n FROM runs WHERE source = 'chat'`);
    expect(typed.rows[0].n).toBe(0);
  } finally {
    await db.end();
  }
});

test('the message box asks the assistant and its conversation opens as a full view', async ({
  page,
}) => {
  await openHome(page);

  await box(page).fill('What needs me today?');
  await box(page).press('Enter');

  const talk = home(page).getByRole('region', { name: 'Conversation with Ask Spark' });
  await expect(talk).toContainText('What needs me today?');
  await talk.getByRole('button', { name: 'Open conversation' }).click();
  await expect(home(page)).toBeHidden();
  await expect(page.getByText('What needs me today?').first()).toBeVisible();
});

test('a paired device keeps the message box and is sent to the Mac to manage the assistant', async ({
  page,
}) => {
  await asPairedPhone(page);
  await openHome(page);

  await expect(box(page)).toBeVisible();
  await expect(home(page).getByText('Manage on your Mac')).toBeVisible();
  await expect(home(page).getByRole('button', { name: 'Name and settings' })).toHaveCount(0);
});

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
  await rail(page)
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

  await rail(page).getByRole('button', { name: /^Home/ }).click();
  await expect(strip(page).getByRole('button', { name: /^Spark 01: Working/ })).toBeVisible();
  await expect(
    home(page).getByRole('list', { name: 'Working now' }).getByRole('listitem'),
  ).toHaveCount(RUNNING);
  await box(page).pressSequentially('typing while fifty Sparks are listed', { delay: 10 });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));

  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > TASK_LIMIT_MS)).toEqual([]);
});
