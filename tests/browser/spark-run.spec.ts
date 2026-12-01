import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { rail } from './browser-view-support.ts';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';

const RUN_TESTS = { kind: 'execute', title: 'Run the test suite', command: 'pnpm test' };

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([
    { title: 'Fix login redirect', run: { status: 'running' } },
    { title: 'Write release notes', run: { status: 'awaiting_approval' }, approval: RUN_TESTS },
    { title: 'Migrate billing tables', run: { status: 'failed', error: 'Tests failed' } },
  ]);
});

async function openSparkRun(page: Page) {
  await page.goto('/');
  await rail(page)
    .getByRole('button', { name: /^Spark Run/ })
    .click();
  const main = page.getByRole('main', { name: 'Spark Run' });
  await expect(main.getByRole('list', { name: 'Runs, newest first' })).toBeVisible();
  return main;
}

const row = (list: Locator, title: string) => list.locator('.sr-row', { hasText: title });

test('Spark Run lists runs with status words and a filter narrows them', async ({ page }) => {
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await expect(list.locator('.sr-row')).toHaveCount(3);
  const audit = await new AxeBuilder({ page }).include('.sr').analyze();
  expect(audit.violations).toEqual([]);
  await expect(row(list, 'Fix login redirect')).toContainText('Working');
  await expect(row(list, 'Write release notes')).toContainText('Needs you');
  await expect(row(list, 'Write release notes')).toContainText('Card waiting: Run the test suite');
  await expect(row(list, 'Migrate billing tables')).toContainText('Failed');
  await expect(row(list, 'Fix login redirect')).toContainText('Plain run');

  const counts = main.getByRole('group', { name: 'Runs by status' });
  await expect(counts.getByRole('button', { name: /Needs you/ })).toContainText('1');
  await expect(counts.getByRole('button', { name: /Working/ })).toContainText('1');

  await counts.getByRole('button', { name: /Needs you/ }).click();
  await expect(list.locator('.sr-row')).toHaveCount(1);
  await expect(list).toContainText('Write release notes');
  await counts.getByRole('button', { name: /Needs you/ }).click();
  await expect(list.locator('.sr-row')).toHaveCount(3);

  await main.getByRole('searchbox', { name: 'Search chat titles' }).fill('billing');
  await expect(list.locator('.sr-row')).toHaveCount(1);
  await main.getByRole('searchbox', { name: 'Search chat titles' }).fill('nothing like this');
  await expect(main.getByRole('heading', { name: 'No runs match these filters' })).toBeVisible();
  await main.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(list.locator('.sr-row')).toHaveCount(3);
});

test('tracking a chat puts it on the board, and a tag survives a reload', async ({ page }) => {
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await row(list, 'Migrate billing tables')
    .getByRole('button', { name: /^Details for/ })
    .click();
  const panel = main.getByRole('complementary', { name: 'Migrate billing tables' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Track as work item' }).click();
  await expect(panel.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Totals' })).toBeVisible();
  await expect(row(list, 'Migrate billing tables')).toContainText('Tracked work');

  await panel.getByRole('textbox', { name: 'Add a tag' }).fill('team');
  await panel.getByRole('button', { name: 'Add tag' }).click();
  await expect(panel.getByRole('alert')).toContainText('key:value');
  await panel.getByRole('textbox', { name: 'Add a tag' }).fill('team:billing');
  await panel.getByRole('button', { name: 'Add tag' }).click();
  await expect(panel.getByText('team:billing')).toBeVisible();

  await panel.getByRole('textbox', { name: 'Add a tag' }).fill('provider:claude');
  await panel.getByRole('button', { name: 'Add tag' }).click();
  await expect(panel.getByRole('alert')).toContainText('Spark sets the provider tag itself');

  await main.getByRole('radio', { name: 'Board' }).click();
  const failed = main.getByRole('region', { name: 'Failed' });
  await expect(failed.getByRole('button', { name: /Migrate billing tables/ })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Held' })).toHaveAttribute('data-empty');
  const loose = main.getByRole('region', { name: 'No work item' });
  await expect(loose).toContainText('Fix login redirect');
  await expect(loose).not.toContainText('Migrate billing tables');

  await page.reload();
  const again = page.getByRole('main', { name: 'Spark Run' });
  await expect(again.getByRole('radio', { name: 'Board' })).toBeChecked();
  await again
    .getByRole('region', { name: 'Failed' })
    .getByRole('button', { name: /Migrate billing tables/ })
    .click();
  const reopened = again.getByRole('complementary', { name: 'Migrate billing tables' });
  await expect(reopened.getByText('team:billing')).toBeVisible();
  await reopened.getByRole('button', { name: 'Remove tag team:billing' }).click();
  await expect(reopened.getByText('team:billing')).toHaveCount(0);

  await reopened.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(reopened.getByRole('button', { name: 'Reopen', exact: true })).toBeVisible();
  await reopened.getByRole('button', { name: 'Stop tracking' }).click();
  await expect(reopened).toContainText('The chat is kept');
  await reopened.getByRole('button', { name: 'Stop tracking' }).click();
  await expect(reopened.getByRole('button', { name: 'Track as work item' })).toBeVisible();
  await expect(again.getByRole('region', { name: 'No work item' })).toContainText(
    'Migrate billing tables',
  );
});

test('the keyboard reaches rows, opens a chat and returns focus from the panel', async ({
  page,
}) => {
  const main = await openSparkRun(page);
  const list = main.getByRole('list', { name: 'Runs, newest first' });
  const first = list.locator('.sr-main').first();
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(list.locator('.sr-main').nth(1)).toBeFocused();

  const details = row(list, 'Fix login redirect').getByRole('button', { name: /^Details for/ });
  await details.focus();
  await page.keyboard.press('Enter');
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Fix login redirect' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('complementary')).toHaveCount(0);
  await expect(details).toBeFocused();

  const open = row(list, 'Fix login redirect').locator('.sr-main');
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main', { name: 'Spark Run' })).toHaveCount(0);
  await expect(page.getByText('Fix login redirect').first()).toBeVisible();
});
