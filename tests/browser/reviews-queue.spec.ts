import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { ago, openReviews, pull, review, stubReviewsPage, summary } from './reviews-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('linked review totals stay unknown until the first response', async ({ page }) => {
  await stubReviewsPage(page, { items: [] });
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/github/reviews/linked', async (route) => {
    await wait;
    await route.fallback();
  });
  try {
    const main = await openReviews(page);
    const tab = main.getByRole('tab', { name: /^To review/ });
    await expect(main.getByText('Loading linked reviews')).toBeAttached();
    await expect(tab).toHaveText('To review');
    await expect(main.getByText('Nothing is waiting for your review.')).toHaveCount(0);
    await main.getByRole('tab', { name: /Your pull requests/ }).click();
    await expect(tab).toHaveText('To review');
    release();
    await expect(tab).toHaveText('To review 0');
  } finally {
    release();
  }
});

test('a fifty-request queue keeps the reading position and navigates filtered results', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1450, height: 940 });
  const items = Array.from({ length: 50 }, (_, k) =>
    pull(String(k + 1), {
      updatedAt: ago(k + 1),
      title:
        [
          'Keep drafts when switching camps',
          'Restore selection after a reconnect',
          'Update the review summary',
          'Handle missing repositories',
          'Refresh the status after a push',
        ][k % 5] +
        ' · ' +
        (k + 1),
      review:
        k === 1
          ? summary({ state: 'running', step: { at: 2, of: 4 } })
          : k % 5 === 0
            ? summary()
            : null,
    }),
  );
  await stubReviewsPage(page, {
    items,
    reviews: { 'acme/api#1': [review({ startedFrom: 'github_auto' })] },
  });
  const main = await openReviews(page);
  await expect(main.getByRole('tab', { name: /^To review/ })).toHaveText('To review 50');
  const rows = main.locator('.rv-row[data-id]');
  await expect(rows).toHaveCount(50);
  await rows.first().click();
  await expect(main.getByText(/Automatic review/)).toBeVisible();
  await rows.nth(32).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await rows.nth(32).click();
  const top = () => rows.nth(32).evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await main.getByRole('button', { name: 'Comfortable' }).click();
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await page.keyboard.press('j');
  await expect(rows.nth(33)).toHaveAttribute('aria-current', 'true');
  await main.getByRole('button', { name: 'Previous pull request' }).click();
  await expect(rows.nth(32)).toHaveAttribute('aria-current', 'true');
  await main.getByRole('button', { name: '1 reviewing' }).click();
  await expect(rows).toHaveCount(1);
  await main.getByRole('tab', { name: /^Focus/ }).click();
  await expect(rows).toHaveCount(49);
});

test('active counts separate running reviews from queued requests', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 800 });
  const items = ['queued', 'running', 'running'].map((state, i) =>
    pull(String(i + 1), { review: summary({ state }) }),
  );
  await stubReviewsPage(page, { items });
  const main = await openReviews(page);
  const tools = main.locator('.rv-tools');
  await expect(tools.getByRole('button', { name: '2 reviewing' })).toBeVisible();
  expect(await tools.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await tools.getByRole('button', { name: '2 reviewing' }).click();
  await expect(main.locator('.rv-row[data-id]')).toHaveCount(2);
  await tools.getByRole('button', { name: 'Filter by review status' }).click();
  await page.getByRole('menuitemradio', { name: /Queued · 1/ }).click();
  await expect(main.locator('.rv-row[data-id]')).toHaveCount(1);
  await expect(main.locator('.rv-row[data-id]')).toContainText('Queued');
});
