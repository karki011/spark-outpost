import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openSettingsTab } from './command-menu.ts';
import {
  expectAxeClean,
  openReviews,
  rowOf,
  settings,
  stubReviewsPage,
} from './reviews-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const last = <T>(list: T[]) => list.at(-1);

test('the gear opens the GitHub settings beside the list and saves each change', async ({
  page,
}) => {
  const server = await stubReviewsPage(page);
  const main = await openReviews(page);
  const gear = main.getByRole('button', { name: 'GitHub settings' });
  await expect(gear).toHaveAttribute('aria-expanded', 'false');
  await gear.click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });
  await expect(panel.getByRole('heading', { name: 'GitHub settings' })).toBeFocused();
  await expect(main.getByRole('region', { name: 'Inbox' })).toBeVisible();

  const auto = panel.getByRole('switch', { name: 'Review automatically' });
  await expect(auto).toBeChecked();
  await expect(panel.getByRole('button', { name: 'Review with', exact: true })).toContainText(
    'Wren',
  );
  await expect(panel).toContainText('1 of 10 on');
  const camps = panel.getByRole('list', { name: 'Review repositories' });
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
  await main.getByRole('button', { name: 'GitHub settings' }).click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });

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

  const others = panel.getByRole('list', { name: 'Review repositories' });
  await expect(others).toContainText('atlas-ui');
  await expect(others).toContainText('Diff only');
  await expect
    .poll(() => last(server.saved)?.repos)
    .toContainEqual({ repo: 'tessellate/atlas-ui', on: false });

  await others.getByRole('button', { name: 'Remove atlas-ui' }).click();
  await expect(panel.getByRole('button', { name: 'Remove atlas-ui' })).toHaveCount(0);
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
  await main.getByRole('button', { name: 'GitHub settings' }).click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });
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
  await expect(main.getByRole('complementary', { name: 'GitHub settings' })).toBeVisible();
});

test('Settings has no GitHub section and its search no longer lists the review rows', async ({
  page,
}) => {
  await stubReviewsPage(page);
  await page.goto('/');
  await openSettingsTab(page, 'Integrations');
  const dialog = page.getByRole('dialog', { name: 'Integrations' });
  await expect(dialog.getByText('Connectors')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'GitHub', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('switch', { name: 'Review automatically' })).toHaveCount(0);
  await expect(dialog.getByRole('switch', { name: 'Follow up on pull requests' })).toHaveCount(0);
  const search = page.getByRole('combobox', { name: 'Search settings' });
  for (const query of ['review automatically', 'follow up on', 'pull request automation']) {
    await search.fill(query);
    await expect(page.getByText(`No settings match “${query}”.`)).toBeVisible();
  }
});

test('the gear reopens GitHub settings on Incoming reviews', async ({ page }) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const gear = main.getByRole('button', { name: 'GitHub settings' });
  await gear.click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });
  await panel.getByRole('tab', { name: 'Your pull requests' }).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toHaveCount(0);
  await gear.click();
  await expect(panel.getByRole('tab', { name: 'Incoming reviews' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('Your pull requests in the panel holds the automation mode and saves it', async ({ page }) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  await main.getByRole('button', { name: 'GitHub settings' }).click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });
  await panel.getByRole('tab', { name: 'Your pull requests' }).click();
  const modes = panel.getByRole('group', { name: 'Pull request automation' });
  await expect(modes.getByRole('button', { name: /^Automatic/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/profile') && response.ok(),
  );
  await modes.getByRole('button', { name: /^Assist me/ }).click();
  await saved;
  await expect(modes.getByRole('button', { name: /^Assist me/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const profile = (await (await page.request.get('/api/setup')).json()).profile;
  expect(profile).toMatchObject({ prFollowUp: true, prFollowUpAsk: true });
  await expect(panel.getByRole('button', { name: 'All GitHub settings…' })).toHaveCount(0);
  await expectAxeClean(page);
});

test('the settings drawer keeps the selected review and its size while switching tabs', async ({
  page,
}) => {
  await stubReviewsPage(page);
  const main = await openReviews(page);
  const title = 'Rotate refresh tokens';
  await rowOf(page, title).click();
  const detail = main.getByRole('article', { name: title });
  await expect(detail).toBeVisible();
  const width = () => detail.evaluate((node) => node.clientWidth);
  const before = await width();
  const gear = main.getByRole('button', { name: 'GitHub settings' });
  await gear.click();
  const drawer = main.getByRole('complementary', { name: 'GitHub settings' });
  await drawer.getByRole('tab', { name: 'Your pull requests' }).click();
  await expect(drawer.getByRole('switch', { name: 'Follow up on pull requests' })).toBeVisible();
  await expect(drawer.getByRole('switch', { name: 'Review automatically' })).toBeHidden();
  expect(await width()).toEqual(before);
  await drawer.getByRole('tab', { name: 'Incoming reviews' }).click();
  await expect(drawer.getByRole('switch', { name: 'Review automatically' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(gear).toBeFocused();
  await expect(detail).toBeVisible();
});

test('the drawer waits for repository counts without flashing an empty state', async ({ page }) => {
  await stubReviewsPage(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/github/review-settings', async (route) => {
    await pending;
    await route.fallback();
  });
  try {
    const main = await openReviews(page);
    await main.getByRole('button', { name: 'GitHub settings' }).click();
    const drawer = main.getByRole('complementary', { name: 'GitHub settings' });
    await expect(drawer.getByText('Loading review settings')).toBeAttached();
    await expect(drawer).not.toContainText('0 of 10 on');
    await expect(drawer).not.toContainText('No repositories yet');
    release();
    await expect(drawer).toContainText('1 of 10 on');
  } finally {
    release();
  }
});
