import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { asPairedPhone } from './paired-phone.ts';
import { openRailMenu } from './rail-menu.ts';
import { seedChats } from './sidebar-seed.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function trackChat(conversationId: string, title: string) {
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ workspace_id: string }>(
      'SELECT workspace_id FROM conversations WHERE id = $1',
      [conversationId],
    );
    await db.query(
      `INSERT INTO work_items (id, workspace_id, conversation_id, title, source)
       VALUES ($1, $2, $3, $4, 'user')`,
      [randomUUID(), rows[0]!.workspace_id, conversationId, title],
    );
  } finally {
    await db.end();
  }
}

async function openSparkRun(page: Page) {
  await page.goto('/');
  await openRailMenu(page, 'Spark Run');
  return page.getByRole('main', { name: 'Spark Run' });
}

test('the No work item group stays clear of the open panel on the board', async ({ page }) => {
  const ids = await seedChats([
    { title: 'Fix login redirect', run: { status: 'running' } },
    { title: 'Migrate billing tables', run: { status: 'failed', error: 'Tests failed' } },
    { title: 'Write release notes', run: { status: 'running' } },
  ]);
  await trackChat(ids[1]!, 'Billing work');
  await page.setViewportSize({ width: 1280, height: 800 });
  const main = await openSparkRun(page);
  await main.getByRole('radio', { name: 'Board' }).click();
  const loose = main.getByRole('region', { name: 'No work item' });
  await loose.getByRole('button', { name: /Fix login redirect/ }).click();
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await expect(panel).toBeVisible();
  await expect(loose.getByRole('button', { name: /Write release notes/ })).toBeVisible();

  const panelBox = (await panel.boundingBox())!;
  const bodyBox = (await main.getByRole('region', { name: 'Board' }).boundingBox())!;
  const looseBox = (await loose.boundingBox())!;
  expect(looseBox.x).toBeGreaterThanOrEqual(bodyBox.x);
  expect(looseBox.x + looseBox.width).toBeLessThanOrEqual(panelBox.x);
  const scrolls = await main
    .getByRole('region', { name: 'Board' })
    .evaluate((body) => body.scrollWidth > body.clientWidth);
  expect(scrolls).toBe(false);
});

test('the Runs and Board control has room around its labels and keeps its keys', async ({
  page,
}) => {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  const main = await openSparkRun(page);
  const group = main.getByRole('radiogroup', { name: 'View' });
  const runs = group.getByRole('radio', { name: 'Runs' });
  const board = group.getByRole('radio', { name: 'Board' });
  const runsBox = (await runs.boundingBox())!;
  const boardBox = (await board.boundingBox())!;
  expect(runsBox.width).toBeGreaterThanOrEqual(72);
  expect(boardBox.width).toBeGreaterThanOrEqual(72);
  expect(Math.abs(runsBox.width - boardBox.width)).toBeLessThanOrEqual(1);
  expect(runsBox.height).toBeGreaterThanOrEqual(28);

  await runs.focus();
  await page.keyboard.press('ArrowRight');
  await expect(board).toBeChecked();
  await expect(board).toBeFocused();
});

test('a panel for a run that left the list says so', async ({ page }) => {
  await seedChats([
    { title: 'Fix login redirect', run: { status: 'running' } },
    { title: 'Migrate billing tables', run: { status: 'failed', error: 'Tests failed' } },
  ]);
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await list.getByRole('button', { name: 'Details for Fix login redirect' }).click();
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('status')).toHaveCount(0);

  const counts = main.getByRole('group', { name: 'Runs by status' });
  await counts.getByRole('button', { name: /Needs you/ }).click();
  await expect(main.getByRole('heading', { name: 'No runs match these filters' })).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('no longer in the list');

  await main.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(list.locator('.sr-row')).toHaveCount(2);
  await expect(panel.getByRole('status')).toHaveCount(0);
});

test('a run newer than the cached board is not called dropped while the board reloads', async ({
  page,
}) => {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  const main = await openSparkRun(page);
  const view = main.getByRole('radiogroup', { name: 'View' });
  await view.getByRole('radio', { name: 'Board' }).click();
  await expect(main.getByText('Fix login redirect')).toBeVisible();
  await view.getByRole('radio', { name: 'Runs' }).click();

  await seedChats([{ title: 'Write release notes', run: { status: 'running' } }]);
  const counts = main.getByRole('group', { name: 'Runs by status' });
  await counts.getByRole('button', { name: /Working/ }).click();
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await list.getByRole('button', { name: 'Details for Write release notes' }).click();
  const panel = main.getByRole('complementary', { name: 'Write release notes' });
  await expect(panel).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/spark-run/board', async (route) => {
    await held;
    await route.continue();
  });
  await view.getByRole('radio', { name: 'Board' }).click();
  await expect(main.getByText('Fix login redirect')).toBeVisible();
  await expect(panel.getByRole('status')).toHaveCount(0);
  release();
  await expect(main.locator('.sr-board').getByText('Write release notes')).toBeVisible();
  await expect(panel.getByRole('status')).toHaveCount(0);
});

test('a run missing from the board is called dropped right after switching back to it', async ({
  page,
}) => {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  const main = await openSparkRun(page);
  const view = main.getByRole('radiogroup', { name: 'View' });
  await main
    .getByRole('list', { name: 'Runs, newest first' })
    .getByRole('button', { name: 'Details for Fix login redirect' })
    .click();
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await view.getByRole('radio', { name: 'Board' }).click();
  await expect(main.locator('.sr-board').getByText('Fix login redirect')).toBeVisible();
  await page.route('**/spark-run/board', async (route) => {
    const response = await route.fetch();
    const board = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...board, noWorkItem: [] } });
  });
  await view.getByRole('radio', { name: 'Runs' }).click();
  await view.getByRole('radio', { name: 'Board' }).click();
  await expect(panel.getByRole('status')).toContainText('no longer in the list');
});

test('queued runs show as Queued, count in the tile and filter', async ({ page }) => {
  await seedChats([
    { title: 'Waiting for a slot', run: { status: 'queued' } },
    { title: 'Fix login redirect', run: { status: 'running' } },
  ]);
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  const queued = list.locator('.sr-row', { hasText: 'Waiting for a slot' });
  await expect(queued).toContainText('Queued');
  await expect(queued).not.toContainText('Working');
  const counts = main.getByRole('group', { name: 'Runs by status' });
  await expect(counts.getByRole('button', { name: /Queued/ })).toContainText('1');
  await counts.getByRole('button', { name: /Queued/ }).click();
  await expect(list.locator('.sr-row')).toHaveCount(1);
  await expect(list).toContainText('Waiting for a slot');
});

test('Load more shows the next page of older runs', async ({ page }) => {
  await seedChats(
    Array.from({ length: 55 }, (_, index) => ({
      title: `Chat ${String(index).padStart(2, '0')}`,
      run: { status: 'succeeded' },
      minutesAgo: index + 1,
    })),
  );
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await expect(list.locator('.sr-row')).toHaveCount(50);
  const more = main.getByRole('button', { name: 'Load more' });
  await expect(more).toBeVisible();
  await more.click();
  await expect(list.locator('.sr-row')).toHaveCount(55);
  await expect(list).toContainText('Chat 54');
  await expect(main.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

test('a paired device has no Spark Run entry and a saved Spark Run view opens Home', async ({
  page,
}) => {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'spark-run'));
  await asPairedPhone(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: /^More/ }).waitFor();
  await expect(page.getByRole('main', { name: 'Spark Run' })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Spark Run', exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: /^More/ }).click();
  const menu = page.getByRole('menu', { name: 'More' });
  await expect(menu.getByRole('menuitem', { name: 'Remote control' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Spark Run' })).toHaveCount(0);
});
