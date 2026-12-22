import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import { seedChats } from './sidebar-seed.ts';
import { firstTurn, linkPieces, seedStartedLine, type Piece } from './threads-seed.ts';

const PROJECT = 'storefront';
const PARENT = 'Orders refactor';
const OTHER = 'Release notes';
const API = 'Orders API';
const DOCS = 'Orders docs';
const PAGE = 'Orders page';
const SKINS = ['apricot', 'graphite'];

const PIECES: readonly Piece[] = [
  { title: API, run: { status: 'succeeded' }, pullRequest: 812 },
  { title: DOCS, run: { status: 'running' } },
  { title: PAGE, run: { status: 'failed', error: 'Tests failed.' } },
];

let base = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-thread-pane-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1500, height: 950 });
  await openChats(page);
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), PROJECT);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  const projectIds = [((await created.json()) as { id: string }).id];
  const [parentId, , ...ids] = await seedChats([
    { title: PARENT, projectIds, run: { status: 'succeeded' } },
    { title: OTHER, projectIds, run: { status: 'succeeded' } },
    ...PIECES.map((piece) => ({ ...piece, projectIds })),
  ]);
  if (!parentId) throw new Error('The chats were not seeded.');
  const pieces = PIECES.map((piece, index) => ({ ...piece, id: ids[index]! }));
  await linkPieces(parentId, PARENT, pieces);
  const { runId } = await firstTurn(parentId);
  await seedStartedLine(
    runId,
    pieces.map(({ id, title }) => ({ id, title, held: false })),
  );
});

const left = (page: Page) => page.getByRole('main');
const right = (page: Page) => page.getByRole('region', { name: /^Right chat: / });
const title = (pane: ReturnType<typeof left>) => pane.getByRole('heading', { level: 1 });
const row = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Camps' })
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${name}`) }));
const switcher = (pane: ReturnType<typeof left>) =>
  pane.getByRole('button', { name: new RegExp(`^\\d of 3 threads of ${PARENT}$`) });
const status = (pane: ReturnType<typeof left>) =>
  pane.getByRole('button', { name: /^Thread status: / });

async function openThread(page: Page, name: string): Promise<void> {
  const lines = left(page).getByRole('list', { name: 'Threads started here' });
  await left(page)
    .getByRole('button', { name: /^3 threads/ })
    .click();
  await lines.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

async function openBeside(page: Page, name: string): Promise<void> {
  await openChats(page);
  await row(page, PARENT).click();
  await openThread(page, name);
  await expect(title(right(page))).toHaveText(name);
}

test('a thread opens beside its camp conversation, and the switcher changes it in place', async ({
  page,
}) => {
  await openBeside(page, DOCS);
  await expect(title(left(page))).toHaveText(PARENT);
  await expect(right(page)).toHaveAccessibleName(`Right chat: ${DOCS}, focused`);
  await expect(row(page, PARENT)).toHaveAttribute('aria-current', 'page');
  await expect(row(page, DOCS)).toHaveCount(0);
  await expect(switcher(left(page))).toHaveCount(0);

  await expect(switcher(right(page))).toHaveText('2 of 3');
  await switcher(right(page)).focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: `Threads of ${PARENT}` });
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    new RegExp(`^${PAGE}.*Needs you`),
    new RegExp(`^${DOCS}.*Working`),
    new RegExp(`^${API}.*Ready for review`),
  ]);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(switcher(right(page))).toBeFocused();
  await switcher(right(page)).click();
  await menu.getByRole('menuitemradio', { name: new RegExp(`^${PAGE}`) }).click();
  await expect(title(right(page))).toHaveText(PAGE);
  await expect(title(left(page))).toHaveText(PARENT);

  for (const skin of SKINS) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.waitForTimeout(400);
    const results = await new AxeBuilder({ page }).include('.chat-head').analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  }

  await right(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(left(page)).toHaveAccessibleName(`Left chat: ${PARENT}, focused`);
  await expect(title(right(page))).toHaveText(PAGE);
});

test('the thread opens full width, and its pane closes back to the camp conversation', async ({
  page,
}) => {
  await openBeside(page, DOCS);
  await right(page).getByRole('button', { name: 'Close right chat' }).click();
  await expect(right(page)).toHaveCount(0);
  await expect(title(left(page))).toHaveText(PARENT);

  await left(page)
    .getByRole('list', { name: 'Threads started here' })
    .getByRole('button', { name: new RegExp(`^${DOCS}`) })
    .click();
  await right(page)
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Orders'),
    });
  await expect(right(page).getByText('notes.txt')).toBeVisible();
  await right(page).getByRole('button', { name: 'Open full width' }).click();
  await expect(right(page)).toHaveCount(0);
  await expect(title(left(page))).toHaveText(DOCS);
  await expect(left(page).getByText('notes.txt')).toBeVisible();
  await expect(row(page, PARENT)).toHaveAttribute('aria-current', 'page');
  await left(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(title(left(page))).toHaveText(PARENT);
});

test('another chat replaces the camp conversation and takes its thread along', async ({ page }) => {
  await openBeside(page, DOCS);
  await row(page, OTHER).click();
  await expect(title(left(page))).toHaveText(OTHER);
  await expect(right(page)).toHaveCount(0);
});

test('Settle in the title marks the thread done, and Reopen undoes it', async ({ page }) => {
  await openBeside(page, API);
  await expect(status(right(page))).toHaveText('Ready for review');
  await status(right(page)).click();
  const menu = page.getByRole('menu', { name: 'Thread status' });
  await expect(menu).toContainText('PR #812 stay as they are');
  const hint = menu.locator('.menu-detail');
  expect(await hint.evaluate((text) => text.scrollWidth <= text.clientWidth)).toBe(true);
  await menu.getByRole('menuitem', { name: /^Settle/ }).click();
  await expect(menu).toHaveCount(0);
  await expect(status(right(page))).toHaveText('Done');
  await expect(status(right(page))).toBeFocused();
  await status(right(page)).click();
  await expect(menu).toContainText('You settled this thread.');
  await menu.getByRole('menuitem', { name: 'Reopen' }).click();
  await expect(status(right(page))).toHaveText('Ready for review');
});

test('on a phone a thread takes the whole screen and leads back', async ({ page }) => {
  await openChats(page);
  await row(page, PARENT).click();
  await expect(title(left(page))).toHaveText(PARENT);
  await page.setViewportSize(PHONE);
  await openThread(page, PAGE);
  await expect(title(left(page))).toHaveText(PAGE);
  await expect(right(page)).toHaveCount(0);
  await expect(switcher(left(page))).toBeVisible();
  await expect(status(left(page))).toBeVisible();
  await expectNoSidewaysScroll(page);
  await left(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(title(left(page))).toHaveText(PARENT);
});
