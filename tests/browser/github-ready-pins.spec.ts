import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { rail } from './browser-view-support.ts';
import { resetTestDatabase } from './database.ts';
import { ago, inbox, pull, stubInbox, type Json } from './github-page-support.ts';

const LIMIT_LINE = '5 repositories are pinned. Unpin one to pin this.';
const BUSY = ['storefront', 'billing-api', 'docs', 'mobile-app', 'infra', 'auth', 'emails', 'cli'];
const QUIET = ['acme/search-service', 'acme/user-profiles', 'acme/release-tools'];

function inRepo(name: string, number: number, overrides: Json = {}): Json {
  const repo = `acme/${name}`;
  return pull(String(number), {
    id: `${repo}#${number}`,
    repo,
    url: `https://github.com/${repo}/pull/${number}`,
    ...overrides,
  });
}

function manyRepos(): Json[] {
  return BUSY.flatMap((name, index) =>
    Array.from({ length: BUSY.length - index }, (_, n) => inRepo(name, index * 10 + n + 1)),
  );
}

function ready(overrides: Json = {}): Json {
  return {
    state: 'ready',
    blockers: [],
    since: ago(3),
    checkedHeadSha: 'a1b2c3d4e5f6',
    checkedAt: ago(0.05),
    chatTitle: 'Coupon lost on address change',
    stackedOn: null,
    followUpItems: 0,
    ...overrides,
  };
}

const MINE = { mine: true, author: 'me', group: 'ready_to_merge', conversationId: 'chat-1' };

const READY_ITEMS: Json[] = [
  inRepo('storefront', 418, {
    ...MINE,
    title: 'Checkout: show the tax line',
    ready: ready({ since: ago(1), chatTitle: 'Tax line order' }),
  }),
  inRepo('storefront', 412, {
    ...MINE,
    title: 'Cart: keep the coupon',
    approvedBy: ['dana'],
    ready: ready(),
  }),
  inRepo('billing-api', 96, { ...MINE, title: 'Invoices: retry the PDF', conversationId: null }),
  inRepo('storefront', 419, {
    ...MINE,
    group: 'waiting',
    title: 'Checkout: tax line on mobile',
    ready: ready({ state: 'almost', blockers: ['stacked'], stackedOn: 418, since: null }),
  }),
  inRepo('billing-api', 97, {
    ...MINE,
    group: 'waiting',
    title: 'Invoices: PDF footer',
    ready: ready({ state: 'almost', blockers: ['follow_up'], followUpItems: 2, since: null }),
  }),
  inRepo('docs', 5, { title: 'Docs typo' }),
];

async function openGithub(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  const nav = main.getByRole('navigation', { name: 'Pull request views' });
  await expect(nav.getByRole('searchbox', { name: 'Filter repositories' })).toBeVisible();
  return { main, nav };
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('GitHub side bar filters repositories and folds the quiet ones', async ({ page }) => {
  await stubInbox(page, inbox({ items: manyRepos(), repos: QUIET }));
  const { main, nav } = await openGithub(page);
  const repoRows = nav.locator('.gh-repo-row');
  const filter = nav.getByRole('searchbox', { name: 'Filter repositories' });

  await expect(repoRows).toHaveCount(6);
  await expect(repoRows.first()).toContainText('storefront');
  const more = nav.getByRole('button', { name: 'Show 5 more' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(repoRows).toHaveCount(11);
  await nav.getByRole('button', { name: 'Show fewer' }).click();
  await expect(repoRows).toHaveCount(6);

  await filter.fill('se');
  await expect(repoRows).toHaveCount(3);
  await expect(repoRows.locator('mark')).toHaveText(['se', 'se', 'se', 'se']);
  await expect(nav.getByRole('button', { name: 'acme/search-service 0' })).toBeVisible();
  await expect(nav.getByText('3 of 11')).toBeVisible();
  await expect(main.getByRole('searchbox', { name: 'Search pull requests' })).toHaveValue('');
  await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();

  await filter.fill('zzz');
  await expect(nav.getByText('No repository matches')).toBeVisible();
  await expect(repoRows).toHaveCount(0);
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(filter).toBeFocused();
  await expect(repoRows).toHaveCount(6);

  await filter.press('ArrowDown');
  await expect(nav.getByRole('button', { name: 'storefront 8' })).toBeFocused();
});

test('GitHub side bar pins up to five repositories and keeps them across a reload', async ({
  page,
}) => {
  await stubInbox(page, inbox({ items: manyRepos(), repos: QUIET }));
  const { nav } = await openGithub(page);
  const names = () => nav.locator('.gh-repo-row .gh-nav-item .l').allTextContents();

  const docs = nav.getByRole('button', { name: 'docs 6' });
  await docs.hover();
  const pinDocs = nav.getByRole('button', { name: 'Pin acme/docs' });
  await expect(pinDocs).toHaveAttribute('aria-pressed', 'false');
  await pinDocs.click();
  await expect(nav.getByRole('button', { name: 'Unpin acme/docs' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(nav.getByText('1 of 5')).toBeVisible();
  await expect(nav.getByText('Others', { exact: true })).toBeVisible();
  expect((await names())[0]).toBe('docs');

  for (const [name, count] of [
    ['infra', 4],
    ['storefront', 8],
    ['auth', 3],
    ['emails', 2],
  ] as const) {
    const row = nav.getByRole('button', { name: `${name} ${count}` });
    await row.focus();
    await page.keyboard.press('p');
    await expect(nav.getByRole('button', { name: `Unpin acme/${name}` })).toBeAttached();
    await expect(row).toBeFocused();
  }
  await expect(nav.getByText('5 of 5')).toBeVisible();
  expect((await names()).slice(0, 5)).toEqual(['docs', 'infra', 'storefront', 'auth', 'emails']);

  const sixth = nav.getByRole('button', { name: 'billing-api 7' });
  await sixth.focus();
  await page.keyboard.press('p');
  await expect(nav.getByRole('status').filter({ hasText: LIMIT_LINE })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Pin acme/billing-api' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  const refused = await page.request.put('/api/github/repo-pins', {
    data: {
      repos: ['acme/a', 'acme/b', 'acme/c', 'acme/d', 'acme/e', 'acme/f'],
    },
  });
  expect(refused.status()).toBe(400);

  await nav.getByRole('button', { name: 'infra 4' }).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Options for acme/infra' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Unpin', 'Move up', 'Move down']);
  await menu.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(names).toEqual(expect.arrayContaining(['infra']));
  expect((await names()).slice(0, 2)).toEqual(['infra', 'docs']);
  await expect(nav.getByText(LIMIT_LINE)).toHaveCount(0);

  await nav.getByRole('button', { name: 'emails 2' }).click({ button: 'right' });
  const last = page.getByRole('menu', { name: 'Options for acme/emails' });
  await expect(last.getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
  await last.getByRole('menuitem', { name: 'Unpin' }).click();
  await expect(nav.getByText('4 of 5')).toBeVisible();

  await expect
    .poll(async () => (await (await page.request.get('/api/github/repo-pins')).json()) as unknown)
    .toEqual({ repos: ['acme/infra', 'acme/docs', 'acme/storefront', 'acme/auth'] });
  await page.reload();
  await expect(nav.getByText('4 of 5')).toBeVisible();
  expect((await names()).slice(0, 4)).toEqual(['infra', 'docs', 'storefront', 'auth']);

  const audit = await new AxeBuilder({ page }).include('.gh-nav').analyze();
  expect(audit.violations).toEqual([]);
});

test('Ready to merge lists finished pull requests by repository with what the rest wait on', async ({
  page,
}) => {
  await stubInbox(page, inbox({ items: READY_ITEMS }));
  const { main, nav } = await openGithub(page);
  await expect(nav.getByRole('button', { name: 'storefront 2 ready to merge, 3' })).toBeVisible();
  await nav.getByRole('button', { name: /^Ready to merge/ }).click();

  const region = main.getByRole('region', { name: 'Pull requests' });
  await expect(region.locator('.gh-colhead')).toHaveText(
    /Name.*Checks.*Review.*From chat.*Ready for/,
  );
  await expect(region.getByText('3 ready to merge')).toBeVisible();
  const list = region.getByRole('list', { name: 'Ready to merge' });
  const rows = list.locator('.gh-main[data-id]');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('#412');
  await expect(rows.nth(0)).toContainText('Approved by dana');
  await expect(rows.nth(0)).toContainText('Coupon lost on address change');
  await expect(rows.nth(0)).toContainText('3 h');
  await expect(rows.nth(1)).toContainText('#418');
  await expect(rows.nth(1)).toContainText('No review needed');
  await expect(rows.nth(2)).toContainText('#96');

  const almost = region.getByRole('region', { name: 'Almost ready' });
  await expect(almost.getByRole('button', { name: /^Almost ready 2/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const waiting = almost.locator('.gh-main[data-id]');
  await expect(waiting).toHaveCount(2);
  await expect(almost).toContainText('Stacked');
  await expect(almost).toContainText('Merge #418 first; this one builds on it.');
  await expect(almost).toContainText('Follow-up running');

  await rows.nth(0).click();
  const pane = main.getByRole('complementary', { name: 'Cart: keep the coupon' });
  const why = pane.getByRole('region', { name: 'Why it is ready' });
  await expect(why.getByRole('listitem')).toHaveCount(6);
  await expect(why).toContainText('All checks pass');
  await expect(why).toContainText('Not a draft, not stacked on an open pull request');
  await expect(why).toContainText('Commit a1b2c3d');
  await expect(pane.getByRole('link', { name: 'Open on GitHub' })).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Open chat' })).toBeVisible();
  await expect(pane.getByRole('button', { name: /merge/i })).toHaveCount(0);

  await page.keyboard.press('End');
  await rows.nth(0).focus();
  await page.keyboard.press('ArrowDown');
  await expect(
    main.getByRole('complementary', { name: 'Checkout: show the tax line' }),
  ).toBeVisible();
  await waiting.first().click();
  const stacked = main.getByRole('complementary', { name: 'Checkout: tax line on mobile' });
  await expect(stacked.getByRole('region', { name: 'What it waits on' })).toContainText('Stacked');

  const audit = await new AxeBuilder({ page }).include('.gh').analyze();
  expect(audit.violations).toEqual([]);
});

test('Home shows one quiet line that opens the Ready to merge list', async ({ page }) => {
  await stubInbox(page, inbox({ items: READY_ITEMS }));
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'home'));
  await page.goto('/');
  const line = page.getByRole('button', {
    name: /3 pull requests ready to merge in 2 repositories/,
  });
  await expect(line).toBeVisible();
  await expect(rail(page).getByRole('button', { name: /^GitHub/ })).toBeVisible();
  await line.click();
  const main = page.getByRole('main', { name: 'GitHub' });
  const view = main
    .getByRole('navigation', { name: 'Pull request views' })
    .getByRole('button', { name: /^Ready to merge/ });
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByRole('list', { name: 'Ready to merge' })).toBeVisible();
});
