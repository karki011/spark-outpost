import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { asPairedPhone } from './paired-phone.ts';
import { openRailMenu } from './rail-menu.ts';
import { seedChats } from './sidebar-seed.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openSparkRun(page: Page) {
  await page.goto('/');
  await openRailMenu(page, 'Spark Run');
  return page.getByRole('main', { name: 'Spark Run' });
}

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

test('a saved Board view choice is ignored', async ({ page }) => {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  await page.addInitScript(() => localStorage.setItem('spark.sparkRun.view', 'board'));
  const main = await openSparkRun(page);
  await expect(main.getByRole('radiogroup', { name: 'View' })).toHaveCount(0);
  await expect(
    main.getByRole('list', { name: 'Runs, newest first' }).locator('.sr-row'),
  ).toHaveCount(1);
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
