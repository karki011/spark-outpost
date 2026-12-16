import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openReviews, review, rowOf, stubReviewsPage } from './reviews-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const listWidth = (page: Page) =>
  page.locator('.rv-list').evaluate((list) => Math.round(list.getBoundingClientRect().width));

test('the list is resized by its handle, with keys and by dragging, and remembered', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const handle = main.getByRole('separator', { name: 'Resize list' });
  await expect(handle).toHaveAttribute('aria-valuemin', '280');
  await expect(handle).toHaveAttribute('aria-valuemax', '560');
  await expect(handle).toHaveAttribute('aria-valuenow', '468');
  expect(await listWidth(page)).toBe(468);

  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '484');
  await expect.poll(() => listWidth(page)).toBe(484);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => listWidth(page)).toBe(452);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => listWidth(page)).toBe(560);

  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 600, box.y + 200, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => listWidth(page)).toBe(280);
  await expect(handle).toHaveAttribute('aria-valuenow', '280');

  await page.reload();
  await expect(main.getByRole('separator', { name: 'Resize list' })).toHaveAttribute(
    'aria-valuenow',
    '280',
  );
  await expect.poll(() => listWidth(page)).toBe(280);

  await main.getByRole('separator', { name: 'Resize list' }).dblclick();
  await expect.poll(() => listWidth(page)).toBe(468);
  await page.reload();
  await expect.poll(() => listWidth(page)).toBe(468);
});

test('at a medium width the list is fixed and the detail stays beside it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await stubReviewsPage(page, { reviews: { 'acme/api#1': [review()] } });
  const main = await openReviews(page);
  await expect(main.getByRole('separator', { name: 'Resize list' })).toBeHidden();
  expect(await listWidth(page)).toBe(300);
  await rowOf(page, 'Rotate refresh tokens').click();
  await expect(main.getByRole('article', { name: 'Rotate refresh tokens' })).toBeVisible();
  await expect(main.getByRole('region', { name: 'To review' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'To review', exact: true })).toBeHidden();
  const overflow = await main.evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('at a narrow width Reviews shows the list or the detail, with Back', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await stubReviewsPage(page, { reviews: { 'acme/api#1': [review()] } });
  const main = await openReviews(page);
  const list = main.getByRole('region', { name: 'To review' });
  await expect(list).toBeVisible();
  await expect(main.getByText('Choose a pull request')).toBeHidden();

  const row = rowOf(page, 'Rotate refresh tokens');
  await row.click();
  const detail = main.getByRole('article', { name: 'Rotate refresh tokens' });
  await expect(detail).toBeVisible();
  await expect(list).toBeHidden();
  await expect(detail.getByRole('button', { name: 'To review', exact: true })).toBeFocused();
  await expect(main.getByRole('tablist')).toBeHidden();
  const overflow = await main.evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await detail.getByRole('button', { name: 'To review', exact: true }).click();
  await expect(detail).toHaveCount(0);
  await expect(list).toBeVisible();
  await expect(row).toBeFocused();

  await row.click();
  await page.keyboard.press('Escape');
  await expect(list).toBeVisible();

  await main.getByRole('button', { name: 'Review settings' }).click();
  await expect(main.getByRole('complementary', { name: 'Review settings' })).toBeVisible();
  await expect(list).toBeVisible();
  await main.getByRole('button', { name: 'Close review settings' }).click();
  await expect(list).toBeVisible();
});

test('at a narrow width the search field opens from its button', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const field = main.getByRole('textbox', { name: 'Search pull requests or paste a link' });
  await expect(field).toBeHidden();
  await main.getByRole('button', { name: 'Search pull requests or paste a link' }).click();
  await expect(field).toBeFocused();
  await field.fill('audit');
  await expect(main.getByRole('region', { name: 'Search results' })).toContainText(
    'Add audit log table',
  );
});
