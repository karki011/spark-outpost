import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeInEveryTheme } from './connector-cards.ts';
import { openChats } from './navigation.ts';
import { resetWithAgents } from './project-chat-kit.ts';

const SHOTS = process.env.SPARK_REVIEW_SHOTS ?? '';

async function shot(page: Page, strip: Locator, name: string) {
  if (!SHOTS) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.mouse.move(0, 0);
    const box = await strip.locator('xpath=ancestor::*[contains(@class,"msg")][1]').boundingBox();
    await page.screenshot({
      path: path.join(SHOTS, `${name}-${scheme}.png`),
      animations: 'disabled',
      ...(box ? { clip: box } : {}),
    });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetWithAgents();
  await page.setViewportSize({ width: 1400, height: 900 });
});

async function ask(page: Page, text: string) {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(text);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await input.press('Enter');
}

const strip = (page: Page) =>
  page.locator('.msg.ai').last().getByRole('region', { name: 'Background tasks' });

const toggle = (scope: Locator) => scope.getByRole('button', { name: /Run the database tests/ });

const head = (scope: Locator) => scope.getByRole('button', { name: /ackground/ });

test('a background shell task shows what it runs, its live output and how it ended', async ({
  page,
}) => {
  await ask(page, 'Run the tests #build #backgroundshell');
  const tasks = strip(page);
  await expect(tasks.locator('.bgt-head')).toContainText('Background task details', {
    timeout: 30_000,
  });
  await expect(tasks.locator('.bgt-tally')).toHaveCount(0);
  await expect(head(tasks)).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle(tasks)).toHaveCount(0);
  await expect(tasks.getByRole('button', { name: 'Stop all' })).toHaveCount(0);
  await expect(page.locator('.msg.ai').last().locator('.background-work')).toHaveCount(0);
  await expect(page.locator('.cs-line.run')).toHaveCount(0);
  await head(tasks).focus();
  await page.keyboard.press('Enter');
  await expect(head(tasks)).toHaveAttribute('aria-expanded', 'true');
  await expect(tasks.getByRole('button', { name: 'Stop all' })).toBeVisible();
  const row = toggle(tasks);
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(row.locator('.bgt-status')).toHaveText('Running');
  await expect(tasks.locator('.bgt-command')).toHaveText('pnpm test:db');
  await expect(tasks.locator('.bgt-tail')).toHaveCount(0);

  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  const tail = tasks.locator('.bgt-tail-lines');
  await expect(tail).toContainText(/\[\d+\/40\] keeps test/);
  await expect(tasks.locator('.bgt-tail-cap')).toHaveText(/updates every 10 s/);
  await expect(tasks.locator('.bgt-summary').first()).toHaveText(/\d+ of 40 tests/);
  await expect(tasks.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  const first = await tail.locator('div').last().textContent();
  await expect(tail.locator('div').last()).not.toHaveText(first ?? '', { timeout: 15_000 });
  await shot(page, tasks, 'bg-running');
  await axeInEveryTheme(page, '.bgt');
  await page.evaluate(() => delete document.documentElement.dataset.skin);
  await page.emulateMedia({ colorScheme: 'light' });

  await expect(row.locator('.bgt-status')).toHaveText('Finished', { timeout: 30_000 });
  await expect(tasks.locator('.bgt-head')).toContainText('Background work');
  await expect(tasks.locator('.bgt-tally')).toHaveText('1 finished');
  await expect(tasks).toContainText('exit 0');
  await expect(tasks.locator('.bgt-tail-cap')).toHaveText('Last lines · final');
  await expect(tail).toContainText('Tests  40 passed (40)');
  await expect(tasks.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(page.locator('.msg.ai').last()).toContainText('The database tests passed.');
  await shot(page, tasks, 'bg-finished');

  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(tasks.locator('.bgt-tail')).toHaveCount(0);

  await head(tasks).click();
  await expect(head(tasks)).toHaveAttribute('aria-expanded', 'false');
  await expect(row).toHaveCount(0);
  await expect(tasks.locator('.bgt-tally')).toHaveText('1 finished');

  await page.reload();
  await expect(head(strip(page))).toHaveAttribute('aria-expanded', 'false');
  await head(strip(page)).click();
  await expect(toggle(strip(page)).locator('.bgt-status')).toHaveText('Finished');
  await expect(strip(page).locator('.bgt-command')).toHaveText('pnpm test:db');
});

test('Stop on one background task stops it through the agent', async ({ page }) => {
  await ask(page, 'Run the tests #build #backgroundshellforever');
  const tasks = strip(page);
  await head(tasks).click({ timeout: 30_000 });
  const row = toggle(tasks);
  await expect(row.locator('.bgt-status')).toHaveText('Running', { timeout: 30_000 });
  await row.click();
  const stop = tasks.getByRole('button', { name: 'Stop', exact: true });
  await stop.click();
  await expect(row.locator('.bgt-status')).toHaveText('Stopped', { timeout: 30_000 });
  await expect(page.locator('.msg.ai').last()).toContainText('You stopped the database tests.');
  await expect(stop).toHaveCount(0);
});
