import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings, openSettingsTab } from './rail-menu.ts';
import { expectAxeClean, openReviews, settings, stubReviewsPage } from './reviews-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const last = <T>(list: T[]) => list.at(-1);

test('the gear opens the review settings beside the list and saves each change', async ({
  page,
}) => {
  const server = await stubReviewsPage(page);
  const main = await openReviews(page);
  const gear = main.getByRole('button', { name: 'Review settings' });
  await expect(gear).toHaveAttribute('aria-expanded', 'false');
  await gear.click();
  const panel = main.getByRole('complementary', { name: 'Review settings' });
  await expect(panel.getByRole('heading', { name: 'Review settings' })).toBeFocused();
  await expect(main.getByRole('region', { name: 'To review' })).toBeVisible();

  const auto = panel.getByRole('switch', { name: 'Review automatically' });
  await expect(auto).toBeChecked();
  await expect(panel.getByRole('combobox', { name: 'Review with' })).toContainText('Wren');
  await expect(panel).toContainText('1 of 10 on');
  const camps = panel.getByRole('list', { name: 'Camp repositories' });
  await expect(camps.getByRole('listitem')).toHaveCount(2);
  await expect(camps).toContainText('Full checkout');
  await expect(camps.getByRole('switch', { name: 'Review api automatically' })).toBeChecked();
  await expectAxeClean(page);

  await camps.getByRole('switch', { name: 'Review web automatically' }).click();
  await expect
    .poll(() => last(server.saved)?.repos)
    .toEqual([
      { repo: 'acme/api', on: true },
      { repo: 'acme/web', on: true },
    ]);
  await expect(panel).toContainText('2 of 10 on');

  await auto.click();
  await expect.poll(() => last(server.saved)?.autoReview).toBe(false);
  await expect(main.getByText('Wren reviews automatically')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(gear).toBeFocused();
});

test('another repository is added by hand, reviewed from the diff, and removed', async ({
  page,
}) => {
  const server = await stubReviewsPage(page);
  const main = await openReviews(page);
  await main.getByRole('button', { name: 'Review settings' }).click();
  const panel = main.getByRole('complementary', { name: 'Review settings' });

  await panel.getByRole('button', { name: 'Add repository…' }).click();
  const input = panel.getByRole('textbox', { name: 'Repository, as owner/name' });
  await expect(input).toBeFocused();
  await input.fill('not a repository');
  await input.press('Enter');
  await expect(panel.getByRole('alert')).toBeVisible();
  await input.fill('acme/api');
  await input.press('Enter');
  await expect(panel.getByRole('alert')).toBeVisible();
  await input.fill('tessellate/atlas-ui');
  await input.press('Enter');

  const others = panel.getByRole('list', { name: 'Other repositories' });
  await expect(others).toContainText('atlas-ui');
  await expect(others).toContainText('Diff only');
  await expect
    .poll(() => last(server.saved)?.repos)
    .toContainEqual({ repo: 'tessellate/atlas-ui', on: false });

  await others.getByRole('button', { name: 'Remove atlas-ui' }).click();
  await expect(others).toHaveCount(0);
  await expect
    .poll(() => last(server.saved)?.repos)
    .not.toContainEqual({ repo: 'tessellate/atlas-ui', on: false });
});

test('at ten repositories on, the rest cannot be switched on', async ({ page }) => {
  const repos = Array.from({ length: 11 }, (_, index) => ({
    repo: `acme/service-${index}`,
    on: index < 10,
    camp: `service-${index}`,
  }));
  await stubReviewsPage(page, { settings: settings({ repos }) });
  const main = await openReviews(page);
  await main.getByRole('button', { name: 'Review settings' }).click();
  const panel = main.getByRole('complementary', { name: 'Review settings' });
  await expect(panel).toContainText('10 of 10 on');
  await expect(
    panel.getByRole('switch', { name: 'Review service-10 automatically' }),
  ).toBeDisabled();
  await expect(panel.getByRole('switch', { name: 'Review service-0 automatically' })).toBeEnabled();
});

test('with nothing to list, Reviews offers to add a repository', async ({ page }) => {
  await stubReviewsPage(page, { items: [], settings: settings({ repos: [] }) });
  const main = await openReviews(page);
  await expect(main.getByRole('heading', { name: 'No repositories yet' })).toBeVisible();
  await expect(main).toContainText('Add a camp or a repository to review its pull requests.');
  await expect(main).toContainText('Or paste a pull request link above to review just that one.');
  await main.getByRole('button', { name: 'Add repository…' }).click();
  await expect(main.getByRole('complementary', { name: 'Review settings' })).toBeVisible();
});

test('Settings → GitHub shows the same three review settings', async ({ page }) => {
  const server = await stubReviewsPage(page);
  await page.goto('/');
  await clickSettings(page);
  await openSettingsTab(page, 'GitHub');
  const dialog = page.getByRole('dialog', { name: 'GitHub' });
  const auto = dialog.getByRole('switch', { name: 'Review automatically' });
  await expect(auto).toBeChecked();
  await expect(dialog.getByRole('combobox', { name: 'Review with' })).toContainText('Wren');
  await expect(dialog.getByRole('list', { name: 'Camp repositories' })).toContainText('api');
  await auto.click();
  await expect.poll(() => last(server.saved)?.autoReview).toBe(false);
  await expect(dialog.getByRole('switch', { name: 'Follow up on pull requests' })).toBeVisible();
});
