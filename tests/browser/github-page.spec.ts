import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { rail } from './browser-view-support.ts';
import { connectorCard } from './connector-cards.ts';
import { resetTestDatabase } from './database.ts';
import { inbox, ITEMS, pull, stubInbox } from './github-page-support.ts';
import { clickSettings, openSettingsTab } from './rail-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('GitHub page sorts pull requests into groups, opens details and marks them seen', async ({
  page,
}) => {
  const calls = await stubInbox(page, inbox());
  await page.goto('/');
  const item = rail(page).getByRole('button', { name: /^GitHub/ });
  await expect(item.getByLabel('New pull request activity')).toBeVisible();
  await item.click();

  const main = page.getByRole('main', { name: 'GitHub' });
  const views = main.getByRole('navigation', { name: 'Pull request views' });
  const all = views.getByRole('button', { name: /^All pull requests/ });
  await expect(all).toHaveAccessibleName('All pull requests 6');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  const review = views.getByRole('button', { name: /^Review requested/ });
  await expect(review).toHaveAccessibleName('Review requested 1 new 4');
  await expect(review).toHaveAttribute('aria-pressed', 'false');
  await expect(views.getByRole('button', { name: /^Ready to merge/ })).toHaveClass(/zero/);

  const region = main.getByRole('region', { name: 'Pull requests' });
  const list = region.getByRole('list', { name: 'Needs your review' });
  const rows = list.locator('.gh-main[data-id]');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Fix timezone in export filenames');
  await expect(rows.first()).toContainText('#1');
  const bots = list.getByRole('button', { name: /Dependency updates/ });
  await expect(bots).toHaveAttribute('aria-expanded', 'false');
  await bots.click();
  await expect(list.getByText('Bump zod')).toBeVisible();
  await bots.click();
  const fixes = region.getByRole('button', { name: /^Needs fixes 1/ });
  await expect(fixes).toHaveAttribute('aria-expanded', 'true');
  await expect(region.getByRole('list', { name: 'Needs fixes' })).toContainText('Retry webhooks');
  await fixes.click();
  await expect(region.getByText('Retry webhooks')).toBeHidden();
  await fixes.click();

  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(list.getByRole('button', { name: /Add audit log table/ })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  expect(calls.seen).toEqual([]);
  await page.keyboard.press('Enter');
  const pane = main.getByRole('complementary', { name: 'Fix timezone in export filenames' });
  await expect(pane).toBeVisible();
  await expect(pane.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/acme/api/pull/1',
  );
  await expect.poll(() => calls.seen).toEqual([{ id: 'acme/api#1', headSha: '1'.repeat(40) }]);
  await expect(rows.first().locator('.gh-dot')).not.toHaveAttribute('data-on');

  await page.keyboard.press('ArrowDown');
  await expect(main.getByRole('complementary', { name: 'Add audit log table' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Open ticket API-198 in Tickets' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('complementary')).toHaveCount(0);
  await expect(list.getByRole('button', { name: /Add audit log table/ })).toBeFocused();

  await all.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const needsFixes = views.getByRole('button', { name: /^Needs fixes/ });
  await expect(needsFixes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(needsFixes).toHaveAttribute('aria-pressed', 'true');
  await expect(all).toHaveAttribute('aria-pressed', 'false');
  await expect(main.getByRole('list', { name: 'Needs fixes' })).toContainText(/Checks failing/);

  await main.getByRole('button', { name: 'Time window' }).click();
  await page.getByRole('menuitemradio', { name: 'Last 30 days' }).click();
  await expect.poll(() => calls.window).toEqual([{ windowDays: 30 }]);

  const audit = await new AxeBuilder({ page }).include('.gh').analyze();
  expect(audit.violations).toEqual([]);
});

test('GitHub page fits narrow, medium and wide windows', async ({ page }) => {
  await stubInbox(page, inbox());
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();
  for (const width of [1440, 1000, 720]) {
    await page.setViewportSize({ width, height: 800 });
    await main.locator('.gh-main[data-id]').first().click();
    const pane = main.getByRole('complementary');
    await expect(pane).toBeVisible();
    await pane.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    await expect(main.getByRole('link', { name: 'Open on GitHub' }).first()).toBeInViewport();
    const overflow = await page.evaluate(() => {
      const page = document.querySelector('.gh')!;
      return {
        page: page.scrollWidth - page.clientWidth,
        list:
          document.querySelector('.gh-list')!.scrollWidth -
          document.querySelector('.gh-list')!.clientWidth,
        document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect({ width, ...overflow }).toEqual({ width, page: 0, list: 0, document: 0 });
    await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0);
  }
});

test('GitHub page keeps details beside the list after Connectors was opened', async ({ page }) => {
  await stubInbox(page, inbox());
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Connectors' }).click();
  await expect(connectorCard(page, 'github')).toBeVisible();
  await page.keyboard.press('Escape');
  await main.locator('.gh-main[data-id]').first().click();
  const pane = main.getByRole('complementary');
  await expect(pane).toBeVisible();
  await pane.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  const list = (await main.getByRole('region', { name: 'Pull requests' }).boundingBox())!;
  const detail = (await pane.boundingBox())!;
  expect(detail.x).toBeGreaterThanOrEqual(list.x + list.width - 1);
  expect(Math.abs(detail.y - list.y)).toBeLessThanOrEqual(1);
});

test('GitHub page filters by repository from the side column', async ({ page }) => {
  await stubInbox(
    page,
    inbox({
      items: [
        ...ITEMS,
        pull('7', {
          id: 'acme/web#7',
          repo: 'acme/web',
          title: 'Polish the web header',
          url: 'https://github.com/acme/web/pull/7',
        }),
      ],
    }),
  );
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  const views = main.getByRole('navigation', { name: 'Pull request views' });
  const rows = main.locator('.gh-main[data-id]');
  await expect(rows).toHaveCount(5);
  const api = views.getByRole('button', { name: 'api 6' });
  const web = views.getByRole('button', { name: 'web 1' });
  await expect(api).toHaveAttribute('title', 'acme/api');

  await web.click();
  await expect(web).toHaveAttribute('aria-pressed', 'true');
  await expect(views.getByRole('button', { name: /^All pull requests/ })).toHaveAccessibleName(
    'All pull requests 1',
  );
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Polish the web header');
  await expect(rows.first()).not.toContainText('acme/web');

  await web.click();
  await expect(web).toHaveAttribute('aria-pressed', 'false');
  await expect(rows).toHaveCount(5);
  await expect(main.getByRole('button', { name: 'Project' })).toHaveCount(0);
  await web.click();
  await expect(rows).toHaveCount(1);
  await page.route(/\/api\/github\/inbox\?refresh=1$/, (route) => route.fulfill({ json: inbox() }));
  await main.getByRole('button', { name: 'Refresh pull requests' }).click();
  await expect(web).toHaveCount(0);
  await expect(rows).toHaveCount(4);
});

test('GitHub page points to Connectors when GitHub is not connected', async ({ page }) => {
  await stubInbox(page, inbox({ connected: false, items: [] }));
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.getByRole('heading', { name: 'See your pull requests here' })).toBeVisible();
  await expect(main.getByRole('navigation')).toHaveCount(0);
  await expect(rail(page).getByLabel('New pull request activity')).toHaveCount(0);
  await main.getByRole('button', { name: 'Open Connectors' }).click();
  await expect(page.getByRole('dialog', { name: 'Connectors' })).toBeVisible();
});

test('GitHub page lists problems and still shows the last pull requests', async ({ page }) => {
  await stubInbox(
    page,
    inbox({ problems: [{ repo: 'acme/web', message: 'Rate limited; showing earlier results' }] }),
  );
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.getByRole('status').filter({ hasText: 'acme/web' })).toContainText(
    'Rate limited',
  );
  await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();
});

test('GitHub page stays usable while a refresh waits on GitHub', async ({ page }) => {
  await stubInbox(page, inbox());
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fresh = inbox({ items: [pull('9', { title: 'Arrived while waiting' }), ...ITEMS] });
  await page.route(/\/api\/github\/inbox\?refresh=1$/, async (route) => {
    await held;
    await route.fulfill({ json: fresh });
  });
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  const rows = main.locator('.gh-main[data-id]');
  await expect(rows.first()).toBeVisible();

  await main.getByRole('button', { name: 'Refresh pull requests' }).click();
  await expect(main.getByText('Refreshing…')).toBeVisible();
  await expect(main.getByRole('status', { name: /Loading/ })).toHaveCount(0);
  await rows.first().click();
  await expect(
    main.getByRole('complementary', { name: 'Fix timezone in export filenames' }),
  ).toBeVisible();
  const views = main.getByRole('navigation', { name: 'Pull request views' });
  await views.getByRole('button', { name: /^Needs fixes/ }).click();
  await expect(main.getByRole('list', { name: 'Needs fixes' })).toContainText('Retry webhooks');

  release();
  await expect(main.getByText('Refreshing…')).toHaveCount(0);
  await views.getByRole('button', { name: /^Review requested/ }).click();
  await expect(main.getByRole('list', { name: 'Review requested' })).toContainText(
    'Arrived while waiting',
  );
});

test('GitHub page picks up new pull requests by itself every two minutes', async ({ page }) => {
  let body = inbox();
  let reads = 0;
  await page.route(/\/api\/github\/inbox$/, (route) => {
    reads += 1;
    return route.fulfill({ json: body });
  });
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const list = page
    .getByRole('main', { name: 'GitHub' })
    .getByRole('list', { name: 'Needs your review' });
  await expect(list.locator('.gh-main[data-id]').first()).toBeVisible();
  const before = reads;

  body = inbox({ items: [pull('9', { title: 'Opened a minute ago' }), ...ITEMS] });
  await page.clock.fastForward(60_000);
  expect(reads).toBe(before);
  await page.clock.fastForward(61_000);
  await expect(list).toContainText('Opened a minute ago');
});

test('GitHub page keeps the pull request list beside a long repository list after Settings opens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const many = Array.from({ length: 32 }, (_, index) =>
    pull(String(index + 10), { repo: `acme/repo-${index}`, id: `acme/repo-${index}#1` }),
  );
  await stubInbox(page, inbox({ items: [...ITEMS, ...many] }));
  await page.goto('/');
  await openSettingsTab(page, 'Connectors');
  await page.keyboard.press('Escape');
  await rail(page)
    .getByRole('button', { name: /^GitHub/ })
    .click();

  const main = page.getByRole('main', { name: 'GitHub' });
  const nav = main.getByRole('navigation', { name: 'Pull request views' });
  const list = main.getByRole('region', { name: 'Pull requests' });
  await expect(list.locator('.gh-main[data-id]').first()).toBeVisible();
  await nav.getByRole('button', { name: 'Show 27 more' }).click();
  const navBox = await nav.boundingBox();
  const listBox = await list.boundingBox();
  if (!navBox || !listBox) throw new Error('GitHub page layout did not render');
  expect(listBox.x).toBeGreaterThanOrEqual(navBox.x + navBox.width - 1);
  expect(Math.abs(listBox.y - navBox.y)).toBeLessThan(4);
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(900);
  expect(await nav.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await nav.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
    900,
  );
});
