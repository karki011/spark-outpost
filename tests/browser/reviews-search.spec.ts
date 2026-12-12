import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { expectAxeClean, openReviews, rowOf, stubReviewsPage } from './reviews-support.ts';

const FIELD = 'Search pull requests or paste a link';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('typing filters both tabs by title, number, author and repository', async ({ page }) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const field = main.getByRole('textbox', { name: FIELD });
  await expect(field).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(field).toBeFocused();

  await field.fill('token');
  await expect(main.getByRole('tablist')).toHaveCount(0);
  await expect(main.getByRole('status').filter({ hasText: 'for' })).toContainText(
    '2 results for “token”',
  );
  const results = main.getByRole('region', { name: 'Search results' });
  await expect(results.getByRole('region', { name: 'To review' })).toContainText(
    'Rotate refresh tokens',
  );
  await expect(results.getByRole('region', { name: 'Your pull requests' })).toContainText(
    'Move billing tokens',
  );
  await expect(rowOf(page, 'Rotate refresh tokens').locator('strong')).toHaveText('token');
  const everywhere = results.getByRole('link', { name: /Search all of GitHub for “token”/ });
  await expect(everywhere).toHaveAttribute('href', /^https:\/\/github\.com\/search\?/);
  await expectAxeClean(page);

  await field.fill('noor');
  await expect(results.locator('.rv-row[data-id]')).toHaveCount(1);
  await expect(results).toContainText('Add audit log table');
  await field.fill('#4');
  await expect(results).toContainText('Retry webhooks');
  await field.fill('nothing like this');
  await expect(results).toContainText('No pull request here matches.');

  await main.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(field).toHaveValue('');
  await expect(main.getByRole('tablist', { name: 'Pull requests' })).toBeVisible();
});

test('a result opens beside the results and Escape clears the search first', async ({ page }) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const field = main.getByRole('textbox', { name: FIELD });
  await field.fill('audit');
  await rowOf(page, 'Add audit log table').click();
  await expect(main.getByRole('article', { name: 'Add audit log table' })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Search results' })).toBeVisible();
  await field.focus();
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('');
  await expect(main.getByRole('article', { name: 'Add audit log table' })).toBeVisible();
});

test('a pasted pull request link is reviewed and listed under Reviewed from a link', async ({
  page,
}) => {
  const server = await stubReviewsPage(page);
  const main = await openReviews(page);
  const field = main.getByRole('textbox', { name: FIELD });
  await field.fill('https://github.com/tessellate/atlas-ui/pull/77');
  const offer = main.getByRole('button', { name: /Review this pull request/ });
  await expect(offer).toContainText('tessellate/atlas-ui #77');
  await expect(offer).toContainText('Diff only');
  await expectAxeClean(page);
  await field.press('Enter');

  await expect
    .poll(() => server.started)
    .toEqual([{ link: 'https://github.com/tessellate/atlas-ui/pull/77' }]);
  await expect(field).toHaveValue('');
  const linked = main
    .getByRole('region', { name: 'To review' })
    .getByRole('region', { name: 'Reviewed from a link' });
  const row = linked.locator('.rv-row[data-id]');
  await expect(row).toContainText('Keyboard focus ring on map pins');
  await expect(row).toContainText('tessellate/atlas-ui #77');
  await expect(row).toContainText('Diff only');
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(main.getByRole('region', { name: 'Review in progress' })).toContainText(
    'Wren will review soon',
  );
});

test('a link to a camp repository says it is reviewed in a full checkout', async ({ page }) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  await main.getByRole('textbox', { name: FIELD }).fill('github.com/acme/api/pull/31');
  await expect(main.getByRole('button', { name: /Review this pull request/ })).toContainText(
    'acme/api #31 · Full checkout',
  );
});

test('a review that cannot start from a link says why and keeps the link', async ({ page }) => {
  await stubReviewsPage(page);
  await page.route('**/api/github/reviews', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 409, json: { error: 'Pick who reviews first.' } })
      : route.fallback(),
  );
  const main = await openReviews(page);
  const field = main.getByRole('textbox', { name: FIELD });
  await field.fill('https://github.com/tessellate/atlas-ui/pull/77');
  await field.press('Enter');
  await expect(main.getByRole('alert')).toContainText('Pick who reviews first.');
  await expect(field).toHaveValue('https://github.com/tessellate/atlas-ui/pull/77');
});
