import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import { notifyChanged, seedChats, type SeedApproval } from './sidebar-seed.ts';
import { linkPieces, seedPlanApproval, type Piece } from './sub-chats-seed.ts';

const SHOT = process.env.SUB_CHATS_SHOT ?? '';
const PROJECT = 'storefront';
const PARENT = 'Checkout rewrite';
const SKINS = { light: 'apricot', dark: 'graphite' } as const;
const question: SeedApproval = {
  kind: 'clarify',
  title: 'Round tax per line or per order?',
  checkpoint: {
    kind: 'clarify',
    question: 'Round tax per line or per order?',
    reason: 'The old code does both.',
  },
};

const PIECES: readonly Piece[] = [
  { title: 'Payments API v2', run: { status: 'succeeded' }, pullRequest: 412 },
  { title: 'Cart totals service', run: { status: 'awaiting_approval' }, approval: question },
  { title: 'Checkout UI', run: { status: 'running' } },
  { title: 'E2E checkout tests', started: false },
  { title: 'Old payments spike', run: { status: 'succeeded' }, archived: true },
];

let base = '';
let parentId = '';
let projectId = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-sub-chats-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), PROJECT);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  projectId = ((await created.json()) as { id: string }).id;
  const inProject = { projectIds: [projectId] };
  const [parent, flaky, orphan, ...ids] = await seedChats([
    { title: PARENT, ...inProject, run: { status: 'succeeded' } },
    { title: 'Fix flaky login spec', ...inProject },
    { title: 'Search index rebuild', ...inProject, run: { status: 'succeeded' } },
    ...PIECES.map((piece) => ({ ...piece, ...inProject })),
  ]);
  if (!parent || !flaky || !orphan) throw new Error('The chats were not seeded.');
  parentId = parent;
  await linkPieces(
    parent,
    PARENT,
    PIECES.map((piece, index) => ({ ...piece, id: ids[index]! })),
  );
  await linkPieces(null, 'Catalog cleanup', [{ title: 'Search index rebuild', id: orphan }]);
  await openChats(page);
  await expect(subRows(page)).toHaveCount(4);
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Chats' });
const project = (page: Page) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: PROJECT });
const tree = (page: Page) => sidebar(page).getByRole('list', { name: `Sub-chats of ${PARENT}` });
const subRows = (page: Page) => tree(page).locator('.row');
const rowButton = (page: Page, title: string) =>
  sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${title}`) }));
const header = (page: Page) => page.locator('header.chat-head');
const crumb = (page: Page) => header(page).getByRole('navigation', { name: 'Parent chat' });

async function deleteFromMenu(page: Page, title: string): Promise<void> {
  await rowButton(page, title).hover();
  await sidebar(page)
    .getByRole('button', { name: `Options for ${title}` })
    .click();
  const menu = page.getByRole('menu', { name: `Options for ${title}` });
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  await menu.getByRole('menuitem', { name: 'Confirm delete' }).click();
}

async function watchParentMarks(page: Page, title: string): Promise<() => Promise<string[]>> {
  await page.evaluate((text) => {
    const marks = new Set<string>();
    const read = () => {
      for (const row of document.querySelectorAll('nav .row')) {
        if (!row.textContent?.includes(text)) continue;
        marks.add(
          (row.querySelector('.parent-mark')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        );
      }
    };
    new MutationObserver(read).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    read();
    Object.assign(globalThis, { parentMarksSeen: marks });
  }, title);
  return () =>
    page.evaluate(() => [...(globalThis as { parentMarksSeen?: Set<string> }).parentMarksSeen!]);
}

async function expectAccessible(page: Page, include: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(include)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const found = results.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${violation.id}: ${node.target.join(' ')} (${node.any[0]?.message ?? ''})`,
    ),
  );
  expect(found).toEqual([]);
}

test('sub-chats sit in a tray under their parent in plan order, each with its status mark', async ({
  page,
}) => {
  await expect(subRows(page).locator('.tt')).toHaveText([
    'Payments API v2',
    'Cart totals service',
    'Checkout UI',
    'E2E checkout tests',
  ]);
  const marks = await subRows(page)
    .locator('.row-open > .status-mark')
    .evaluateAll((found) => found.map((mark) => mark.getAttribute('data-mark')));
  expect(marks).toEqual(['review', 'needs', 'working', 'held']);
  await expect(subRows(page).locator('.sub-status')).toHaveCount(0);
  const colour = (title: string) =>
    subRows(page)
      .filter({ hasText: title })
      .locator('.status-mark')
      .evaluate((element) => getComputedStyle(element).color);
  expect(await colour('Cart totals service')).not.toBe(await colour('E2E checkout tests'));
  await expect(project(page).locator('.tt', { hasText: 'Payments API v2' })).toHaveCount(1);
  await expect(project(page).locator('.row-tree > .row .tt')).toHaveText([PARENT]);
  await expect(rowButton(page, PARENT)).toHaveAccessibleName(/sub-chats: 1 needs you/);
  await expect(rowButton(page, PARENT)).toHaveAccessibleName(/4 sub-chats/);
  await expect(rowButton(page, 'Payments API v2')).toHaveAccessibleDescription(/Ready for review/);
  await expect(rowButton(page, 'E2E checkout tests')).toHaveAttribute('title', /Held/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [theme, skin] of Object.entries(SKINS)) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await expectAccessible(page, 'nav.side');
    if (SHOT && theme === 'dark') await sidebar(page).screenshot({ path: SHOT });
  }
});

test('a project draws no tree line, and hover colours the title without a fill', async ({
  page,
}) => {
  const plain = project(page).locator('.rows > li.row', { hasText: 'Fix flaky login spec' });
  const parentRow = project(page).locator('.rows > li.row-tree > .row.has-subs');
  const drawn = (row: typeof plain, pseudo: string) =>
    row.evaluate((element, which) => getComputedStyle(element, which).borderLeftWidth, pseudo);
  expect(await drawn(plain, '::after')).toBe('0px');
  expect(await drawn(parentRow, '::after')).toBe('0px');
  expect(await drawn(subRows(page).first().locator('.row-open'), '::before')).toBe('0px');
  await expect(sidebar(page).locator('.chat-glyph')).toHaveCount(0);
  const title = plain.locator('.tt');
  const before = await title.evaluate((element) => getComputedStyle(element).color);
  await rowButton(page, 'Fix flaky login spec').hover();
  await expect
    .poll(() => title.evaluate((element) => getComputedStyle(element).color))
    .not.toBe(before);
  expect(await plain.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)',
  );
  for (const target of [rowButton(page, 'Fix flaky login spec'), rowButton(page, PARENT)]) {
    expect(await target.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer');
  }
  expect(
    await project(page)
      .locator('.proj-head')
      .evaluate((element) => getComputedStyle(element).cursor),
  ).toBe('pointer');
});

test('a parent does not fold, and arrows move between it and its sub-chats', async ({ page }) => {
  await page.evaluate(() => {
    const key = 'spark-outpost.sidebar.collapsed-projects';
    const folded = JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
    const parent = document.querySelector<HTMLElement>('nav .row.has-subs')!.dataset.chat;
    localStorage.setItem(key, JSON.stringify([...folded, `sub-chats:${parent}`]));
  });
  await page.reload();
  await openChats(page);
  await expect(subRows(page)).toHaveCount(4);
  await expect(sidebar(page).getByRole('button', { name: /sub-chats of/ })).toHaveCount(0);
  await expect(rowButton(page, PARENT)).not.toHaveAttribute('aria-expanded');

  await rowButton(page, PARENT).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(subRows(page)).toHaveCount(4);
  await page.keyboard.press('ArrowRight');
  await expect(rowButton(page, 'Payments API v2')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(rowButton(page, PARENT)).toBeFocused();
});

test('a sub-chat row stays one line, with its mark before the title', async ({ page }) => {
  for (const title of ['Payments API v2', 'Checkout UI']) {
    const row = subRows(page).filter({ hasText: title });
    const [rowBox, markBox, titleBox] = [
      (await row.boundingBox())!,
      (await row.locator('.status-mark').boundingBox())!,
      (await row.locator('.tt').boundingBox())!,
    ];
    expect(rowBox.height).toBeLessThanOrEqual(30);
    expect(markBox.x + markBox.width).toBeLessThanOrEqual(titleBox.x);
    expect(
      Math.abs(markBox.y + markBox.height / 2 - (titleBox.y + titleBox.height / 2)),
    ).toBeLessThan(2);
  }
});

test('a sub-chat opens from the tree and its header leads back to the parent', async ({ page }) => {
  await rowButton(page, 'Cart totals service').click();
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText('Cart totals service');
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expect(subRows(page).filter({ hasText: 'Cart totals service' })).toHaveClass(/active/);
  await expectAccessible(page, 'header.chat-head');
  await crumb(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText(PARENT);
  await expect(crumb(page)).toHaveCount(0);
  await expect(header(page).locator('.sub-status')).toHaveCount(0);
});

test('search and History list sub-chats flat, marked with their parent', async ({ page }) => {
  await sidebar(page).getByRole('searchbox').fill('Payments API');
  const found = sidebar(page).locator('.row', { hasText: 'Payments API v2' });
  await expect(found.locator('.parent-mark')).toHaveText(`↳ , sub-chat of ${PARENT}`);
  await expect(found.locator('.status-mark')).toHaveAttribute('data-mark', 'review');
  await expect(found.locator('.row-open')).toHaveAccessibleDescription(/Ready for review/);
  await expect(tree(page)).toHaveCount(0);
  await sidebar(page).getByRole('searchbox').fill('');
  await expect(subRows(page)).toHaveCount(4);

  await sidebar(page)
    .getByRole('tab', { name: /^History/ })
    .click();
  const archived = sidebar(page).locator('.row', { hasText: 'Old payments spike' });
  await expect(archived.locator('.parent-mark')).toHaveText(`↳ , sub-chat of ${PARENT}`);
  await expect(archived.locator('.status-mark')).toHaveAttribute('data-mark', 'done');
  await expect(archived.locator('.row-open')).toHaveAccessibleDescription(/Done/);
});

test('a chat whose parent was deleted stays at the top and says what it was part of', async ({
  page,
}) => {
  const orphan = project(page).locator('.row', { hasText: 'Search index rebuild' });
  await expect(orphan.locator('.parent-mark')).toHaveText('· , was part of Catalog cleanup');
  await expect(tree(page).locator('.row', { hasText: 'Search index rebuild' })).toHaveCount(0);

  await seedPlanApproval(parentId);
  const left = project(page).locator('.row', { hasText: 'Checkout UI' });
  const deleted = page.getByRole('status').filter({ hasText: `Deleted ${PARENT}` });
  await deleteFromMenu(page, PARENT);
  await expect(left.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  await deleted.getByRole('button', { name: 'Undo' }).click();
  await expect(subRows(page)).toHaveCount(4);

  const gone = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      response.url().endsWith(`/api/conversations/${parentId}`),
    { timeout: 20_000 },
  );
  const search = sidebar(page).getByRole('searchbox');
  const found = sidebar(page).locator('.row', { hasText: 'Checkout UI' });
  await search.fill('Checkout');
  await expect(found.locator('.parent-mark')).toHaveText(`↳ , sub-chat of ${PARENT}`);
  await deleteFromMenu(page, PARENT);
  await expect(found.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  const marksSeen = await watchParentMarks(page, 'Checkout UI');
  expect((await gone).status()).toBe(204);
  await expect(deleted).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Could not delete' })).toHaveCount(0);
  await expect(rowButton(page, PARENT)).toHaveCount(0);
  await expect(found.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  await search.fill('');
  await expect(left.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  await expect(tree(page)).toHaveCount(0);
  expect(await marksSeen()).toEqual([`· , was part of ${PARENT}`]);
  await openChats(page);
  await expect(left.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  await expect(tree(page)).toHaveCount(0);
});

test('the breadcrumb and the tree fit a phone', async ({ page }) => {
  await rowButton(page, 'Cart totals service').click();
  await expect(crumb(page)).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(crumb(page).getByRole('button', { name: `Back to ${PARENT}` })).toBeVisible();
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).click();
  await expect(subRows(page)).toHaveCount(4);
  await expect(subRows(page).locator('.status-mark').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('a focused sub-chat that turns done stays until focus leaves it, then tucks', async ({
  page,
}) => {
  const run = { status: 'succeeded' };
  const [taxes] = await seedChats([{ title: 'Tax tables', projectIds: [projectId], run }]);
  await linkPieces(parentId, PARENT, [{ title: 'Tax tables', id: taxes!, run }]);
  await page.reload();
  await openChats(page);
  await expect(subRows(page)).toHaveCount(5);
  const payments = rowButton(page, 'Payments API v2');
  await payments.focus();
  const db = openTestDb();
  try {
    await db.query(`UPDATE pr_watches SET pr_state = 'merged', phase = 'done'`);
  } finally {
    await db.end();
  }
  const paymentsId = await tree(page)
    .locator('[data-chat]', { hasText: 'Payments API v2' })
    .getAttribute('data-chat');
  await notifyChanged('conversation', paymentsId!);
  await expect(payments.getByRole('img', { name: 'Pull request merged' })).toBeVisible();
  await expect(payments).toBeFocused();
  await sidebar(page).getByRole('searchbox').focus();
  await expect(sidebar(page).getByRole('button', { name: /^3 done/ })).toBeVisible();
  await expect(payments).toHaveCount(0);
});
