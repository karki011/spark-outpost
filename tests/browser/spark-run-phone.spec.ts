import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { overflowReport, seedLongRuns } from './spark-run-long-rows.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openSparkRun(page: Page) {
  await seedLongRuns(page);
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'spark-run'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main.getByRole('list', { name: 'Runs, newest first' }).waitFor();
  return main;
}

test('long titles, branches and tags never make the page scroll sideways', async ({ page }) => {
  const main = await openSparkRun(page);
  const { scroll, client } = await overflowReport(page);
  expect(scroll).toBe(client);
  const rows = main.locator('.sr-row');
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(client);
    const details = await row.locator('.sr-details').boundingBox();
    expect(details!.x + details!.width).toBeLessThanOrEqual(client);
  }
});

test('the filters use the full width of a phone', async ({ page }) => {
  const main = await openSparkRun(page);
  const search = await main.getByRole('searchbox', { name: 'Search chat titles' }).boundingBox();
  const group = await main.getByRole('group', { name: 'Filters' }).boundingBox();
  const wrapper = await main.locator('.sr-find').boundingBox();
  expect(wrapper!.width).toBeGreaterThan(group!.width - 40);
  expect(search!.width).toBeGreaterThan(200);
  const status = await main.getByRole('button', { name: /Status/ }).boundingBox();
  const way = await main.getByRole('button', { name: /Way/ }).boundingBox();
  expect(Math.abs(status!.y - way!.y)).toBeLessThan(2);
});

test('details open as a full-screen sheet that holds focus and gives it back', async ({ page }) => {
  const main = await openSparkRun(page);
  const opener = main.getByRole('button', { name: /^Details for Investigate/ });
  await opener.click();
  const sheet = main.getByRole('dialog', { name: /^Investigate/ });
  await expect(sheet).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  expect((await overflowReport(page)).scroll).toBe(390);
  await expect(sheet.getByRole('heading', { name: /^Investigate/ })).toBeFocused();

  const close = sheet.getByRole('button', { name: 'Close details' });
  await expect(close).toContainText('Close');
  await close.focus();
  await page.keyboard.press('Shift+Tab');
  for (let step = 0; step < 12; step += 1) {
    expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab');
  }
  expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);

  await sheet.getByRole('button', { name: 'Track as work item' }).click();
  await expect(sheet.getByText('Tracked work')).toBeVisible();
  await expect(sheet.getByRole('heading', { name: /^Investigate/ })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
});

test('the scroll lock follows the window across the phone breakpoint', async ({ page }) => {
  const main = await openSparkRun(page);
  await main.getByRole('button', { name: /^Details for Investigate/ }).click();
  await expect(main.getByRole('dialog', { name: /^Investigate/ })).toBeVisible();
  const lock = () => page.evaluate(() => document.body.style.overflow);
  expect(await lock()).toBe('hidden');

  await page.setViewportSize({ width: 900, height: 844 });
  await expect(main.getByRole('complementary', { name: /^Investigate/ })).toBeVisible();
  await expect.poll(lock).toBe('');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(main.getByRole('dialog', { name: /^Investigate/ })).toBeVisible();
  await expect.poll(lock).toBe('hidden');

  await page.keyboard.press('Escape');
  await expect(main.getByRole('dialog')).toHaveCount(0);
  expect(await lock()).toBe('');
});

test('the Close button closes the sheet', async ({ page }) => {
  const main = await openSparkRun(page);
  await main.getByRole('button', { name: /^Details for Investigate/ }).click();
  await main.getByRole('button', { name: 'Close details' }).tap();
  await expect(main.getByRole('dialog')).toHaveCount(0);
});
