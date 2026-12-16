import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openReviews, settings, stubReviewsPage } from './reviews-support.ts';

test('review settings keep a large list stable, searchable and filterable', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  const repos = Array.from({ length: 63 }, (_, index) => ({
    repo: 'acme/service-' + String(index).padStart(2, '0'),
    on: index >= 60,
    camp: index % 2 ? 'API' : null,
  }));
  const server = await stubReviewsPage(page, { settings: settings({ repos }) });
  const main = await openReviews(page);
  const gear = main.getByRole('button', { name: 'Review settings' });
  await gear.click();
  const panel = main.getByRole('complementary', { name: 'Review settings' });
  const rows = panel.getByRole('list', { name: 'Review repositories' }).getByRole('listitem');
  await expect(rows).toHaveCount(63);
  await expect(rows.first()).toContainText('service-60');
  await expect(panel).toContainText('3 of 10 on');
  await expect(panel).toContainText('63 shown');

  const change = rows.nth(35).getByRole('switch');
  await expect(change).toHaveAccessibleName('Review service-32 automatically');
  await change.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const search = panel.getByRole('searchbox', { name: 'Search owner or repository' });
  await expect(search).toBeInViewport();
  const y = () => change.evaluate((el) => el.getBoundingClientRect().top);
  const before = await y();
  await change.click();
  await expect.poll(() => server.saved.length).toBe(1);
  await expect(change).toHaveAccessibleName('Review service-32 automatically');
  await expect(change).toBeChecked();
  expect(await y()).toBeCloseTo(before, 0);
  await search.fill('ACME 32');
  await expect(rows).toHaveCount(1);
  await expect(panel).toContainText('1 shown');
  await expect(panel).toContainText('4 of 10 on');
  await search.press('Escape');
  await expect(rows).toHaveCount(63);
  const filter = panel.getByRole('button', { name: 'Filter repositories' });
  await filter.click();
  await page.getByRole('menuitemradio', { name: 'Disabled' }).click();
  await expect(rows).toHaveCount(59);
  await filter.click();
  await page.getByRole('menuitemradio', { name: 'Enabled' }).click();
  await expect(rows).toHaveCount(4);
  await search.fill('missing');
  await expect(panel).toContainText('No matching repositories.');
  await expect(panel).toContainText('0 shown');
  await panel.getByRole('button', { name: 'Close review settings' }).click();
  await gear.click();
  await expect(rows.first()).toContainText('service-32');
});
