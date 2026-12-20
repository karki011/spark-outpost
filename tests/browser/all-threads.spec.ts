import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import { seedCampConversation, seedChats } from './sidebar-seed.ts';
import { linkPieces, type Piece } from './threads-seed.ts';

const SHOTS = process.env.ALL_THREADS_SHOTS ?? '';
const STORE = 'storefront';
const DOCS = 'handbook';
const PIECES: readonly Piece[] = [
  { title: 'Payments API v2', run: { status: 'succeeded' }, pullRequest: 412 },
  { title: 'Cart totals service', run: { status: 'failed', error: 'Tests failed.' } },
  { title: 'Checkout UI', run: { status: 'running' } },
  { title: 'E2E checkout tests', started: false, startsAfter: ['Checkout UI'] },
];

let base = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-all-threads-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function addCamp(page: Page, name: string): Promise<string> {
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), name);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  const store = await addCamp(page, STORE);
  const docs = await addCamp(page, DOCS);
  const [camp, ...ids] = await seedChats([
    { title: 'Checkout rewrite', projectIds: [store], run: { status: 'succeeded' } },
    ...PIECES.map((piece) => ({
      ...piece,
      unread: piece.run?.status === 'failed' || piece.run?.status === 'succeeded',
      projectIds: [store],
    })),
    { title: 'Style guide pass', projectIds: [docs], run: { status: 'running' } },
    { title: 'Old idea', projectIds: [docs], run: { status: 'succeeded' }, archived: true },
  ]);
  await seedCampConversation(store, camp!);
  await linkPieces(
    camp!,
    'Checkout rewrite',
    PIECES.map((piece, index) => ({ ...piece, id: ids[index]! })),
  );
  await openChats(page);
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const view = (page: Page) => page.getByRole('main', { name: 'Lookout' });
const table = (page: Page) => view(page).getByRole('table');
const titles = (page: Page) => table(page).locator('.at-open');
const lookoutRow = (page: Page) => sidebar(page).getByRole('button', { name: /^Lookout/ });

async function openAllThreads(page: Page): Promise<void> {
  await lookoutRow(page).click();
  await expect(table(page)).toBeVisible();
}

test('the Lookout tab lists open chats in every camp, grouped by status', async ({ page }) => {
  await openAllThreads(page);
  await expect(table(page).locator('.lookout-group th')).toHaveText([
    /^Needs you · 1/,
    /^Ready for review · 1/,
    /^Working · 2/,
    /^Held · 1/,
    /^Done · 1/,
  ]);
  const inGroup = (status: string) =>
    table(page).locator(`tbody[data-group="${status}"] .at-open`).allInnerTexts();
  expect(await inGroup('needs_you')).toEqual(['Cart totals service']);
  expect(await inGroup('ready_for_review')).toEqual(['Payments API v2']);
  expect((await inGroup('working')).toSorted()).toEqual(['Checkout UI', 'Style guide pass']);
  expect(await inGroup('held')).toEqual(['E2E checkout tests']);
  expect(await inGroup('done')).toEqual(['Checkout rewrite']);
  const payments = table(page).getByRole('row', { name: /Payments API v2/ });
  await expect(payments).toContainText('storefront');
  await expect(payments).toContainText('Started by Checkout rewrite');
  await expect(payments.getByRole('link', { name: 'Pull request 412' })).toBeVisible();
  await expect(table(page)).not.toContainText('Old idea');
});

test('the status filters narrow the table', async ({ page }) => {
  await openAllThreads(page);
  await view(page).getByRole('button', { name: 'Filter chats' }).click();
  const working = view(page).getByRole('button', { name: /^Working/ });
  await expect(working).toHaveAccessibleName('Working 2');
  expect(await working.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await working.click();
  await expect(working).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => (await titles(page).allInnerTexts()).toSorted())
    .toEqual(['Checkout UI', 'Style guide pass']);
  await view(page).getByRole('button', { name: 'Any status' }).click();
  await expect(titles(page)).toHaveCount(6);
});

test('Lookout mounts only the selected map and releases it on return to the list', async ({
  page,
}) => {
  await addCamp(page, 'empty-project');
  const old = await addCamp(page, 'past-project');
  await seedChats([
    { title: 'History only', projectIds: [old], archived: true, run: { status: 'succeeded' } },
  ]);
  await openChats(page);
  await openAllThreads(page);
  const views = view(page).getByRole('group', { name: 'Lookout views' });
  await views.getByRole('button', { name: 'World map' }).click();
  const atlas = view(page).getByRole('region', { name: 'World map' });
  await expect(atlas.getByRole('button', { name: 'Explore storefront' })).toBeVisible();
  await expect(atlas.getByRole('button', { name: /^Explore (empty|past)-project/ })).toHaveCount(0);
  await views.getByRole('button', { name: 'Camp world' }).click();
  await expect(atlas).toHaveCount(0);
  await expect(view(page).getByLabel('Explore with arrow keys.', { exact: false })).toBeVisible();
  await view(page).getByRole('button', { name: 'Travel to a camp' }).click();
  const travel = page.getByRole('dialog', { name: 'Travel to a camp' });
  await expect(travel.getByRole('button', { name: /storefront/ })).toBeVisible();
  await expect(travel).not.toContainText(/empty-project|past-project/);
  await page.keyboard.press('Escape');
  await views.getByRole('button', { name: 'List view' }).click();
  await expect(table(page)).toBeVisible();
  await expect(view(page).locator('canvas')).toHaveCount(0);
});

test('keys reach the view, and a chat opens in place with Enter', async ({ page }) => {
  await lookoutRow(page).focus();
  await page.keyboard.press('Enter');
  await expect(table(page)).toBeVisible();
  await expect(lookoutRow(page)).toHaveAttribute('aria-current', 'page');
  await titles(page).filter({ hasText: 'Checkout UI' }).focus();
  await page.keyboard.press('Enter');
  await expect(view(page)).toHaveCount(0);
  await expect(page.locator('header.chat-head h1')).toHaveText('Checkout UI');
});

test('the Lookout row marks itself, and a camp chat goes back to the chats list', async ({
  page,
}) => {
  await openAllThreads(page);
  await expect(lookoutRow(page)).toHaveAttribute('aria-current', 'page');
  await expect(
    view(page).getByText('1 needs you · 2 working · 1 ready for review · 1 held'),
  ).toBeVisible();
  await sidebar(page)
    .getByRole('button', { name: /Checkout rewrite/ })
    .first()
    .click();
  await expect(view(page)).toHaveCount(0);
  await expect(page.locator('header.chat-head h1')).toHaveText('Checkout rewrite');
});

test('the view passes an accessibility check in light and dark', async ({ page }) => {
  await openAllThreads(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const skin of ['apricot', 'graphite']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.waitForTimeout(300);
    const results = await new AxeBuilder({ page })
      .include('main.all-threads')
      .include('nav.side')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `all-threads-${skin}.png`) });
  }
});

test('on a phone Lookout fits the screen and can open Camp World', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('spark-outpost.view', 'threads'));
  await page.reload();
  await expect(table(page)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await view(page).getByRole('button', { name: 'Explore camp world' }).click();
  await expect(view(page).getByLabel('Explore with arrow keys.', { exact: false })).toBeVisible();
});

test('new results follow the active filter and open the owning chat', async ({ page }) => {
  await openAllThreads(page);
  const results = view(page).getByRole('region', { name: 'New results' });
  const failed = results.getByRole('button', { name: /Cart totals service.*Failed/ });
  await expect(failed).toBeVisible();
  await view(page).getByRole('button', { name: 'Filter chats' }).click();
  await view(page)
    .getByRole('button', { name: /^Working/ })
    .click();
  await expect(results).toHaveCount(0);
  await view(page).getByRole('button', { name: 'Any status' }).click();
  await failed.press('Enter');
  await expect(page.locator('header.chat-head h1')).toHaveText('Cart totals service');
  await openAllThreads(page);
  await expect(failed).toHaveCount(0);
});
