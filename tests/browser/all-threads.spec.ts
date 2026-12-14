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
    ...PIECES.map((piece) => ({ ...piece, projectIds: [store] })),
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
const rail = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const view = (page: Page) => page.getByRole('main', { name: 'Lookout' });
const table = (page: Page) => view(page).getByRole('table');
const titles = (page: Page) => table(page).locator('.at-open');
const campChoice = (page: Page, name: RegExp) =>
  sidebar(page).getByRole('list', { name: 'Camps' }).getByRole('button', { name });

async function openAllThreads(page: Page): Promise<void> {
  await sidebar(page).getByRole('tab', { name: 'Lookout' }).click();
  await expect(table(page)).toBeVisible();
}

test('the Lookout tab lists open chats in every camp, grouped by status', async ({ page }) => {
  await openAllThreads(page);
  await expect(rail(page).locator('[aria-current="page"]')).toContainText('Lookout');
  await expect(table(page).locator('.at-group th')).toHaveText([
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

test('the camp filter and status filters narrow the table', async ({ page }) => {
  await openAllThreads(page);
  await expect(campChoice(page, /^All camps, 6 chats/)).toHaveAttribute('aria-pressed', 'true');
  await campChoice(page, /^handbook/).click();
  await expect(titles(page)).toHaveText(['Style guide pass']);
  await campChoice(page, /^All camps/).click();
  const working = view(page).getByRole('button', { name: /^Working/ });
  await working.click();
  await expect(working).toHaveAttribute('aria-pressed', 'true');
  expect((await titles(page).allInnerTexts()).toSorted()).toEqual([
    'Checkout UI',
    'Style guide pass',
  ]);
  await expect(campChoice(page, /^storefront, 1 chat$/)).toBeVisible();
  await view(page).getByRole('button', { name: 'Any status' }).click();
  await expect(titles(page)).toHaveCount(6);
});

test('keys reach the view, and a chat opens in place with Enter', async ({ page }) => {
  const active = sidebar(page).getByRole('tab', { name: /^Active/ });
  await active.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(sidebar(page).getByRole('tab', { name: 'Lookout' })).toBeFocused();
  await expect(table(page)).toBeVisible();
  await titles(page).filter({ hasText: 'Checkout UI' }).focus();
  await page.keyboard.press('Enter');
  await expect(view(page)).toHaveCount(0);
  await expect(page.locator('header.chat-head h1')).toHaveText('Checkout UI');
  await expect(sidebar(page).getByRole('tab', { name: /^Active/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('the Lookout left bar item opens the same view, and Camps goes back', async ({ page }) => {
  await rail(page)
    .getByRole('button', { name: /^Lookout/ })
    .click();
  await expect(table(page)).toBeVisible();
  await expect(sidebar(page).getByRole('tab', { name: 'Lookout' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await rail(page)
    .getByRole('button', { name: /^Camps/ })
    .click();
  await expect(view(page)).toHaveCount(0);
  await expect(sidebar(page).getByRole('tab', { name: /^Active/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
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

test('on a phone the table scrolls inside its box', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('spark-outpost.view', 'threads'));
  await page.reload();
  await expect(table(page)).toBeVisible();
  await expectNoSidewaysScroll(page);
});
