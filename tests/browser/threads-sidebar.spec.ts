import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats, openFromMore } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import {
  notifyChanged,
  seedCampConversation,
  seedChats,
  type SeedApproval,
} from './sidebar-seed.ts';
import { linkPieces, seedPlanApproval, type Piece } from './threads-seed.ts';

const SHOT = process.env.THREADS_SHOT ?? '';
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
  { title: 'E2E checkout tests', started: false, startsAfter: ['Checkout UI'] },
  { title: 'Old payments spike', run: { status: 'succeeded' }, archived: true },
];

let base = '';
let parentId = '';
let projectId = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-threads-')));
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
  await expect(campRows(page)).toHaveCount(7);
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const project = (page: Page) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: PROJECT });
const campRows = (page: Page) => project(page).locator('li.row[data-chat]');
const threadRow = (page: Page, title: string) => campRows(page).filter({ hasText: title });
const rowButton = (page: Page, title: string) =>
  sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${title}`) }));
const header = (page: Page) => page.locator('header.chat-head');
const crumb = (page: Page) => header(page).getByRole('navigation', { name: 'Camp conversation' });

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

test('threads sit under their parent, each with its status mark named', async ({ page }) => {
  for (const [title, status, word] of [
    ['Payments API v2', 'ready_for_review', 'Ready for review'],
    ['Cart totals service', 'needs_you', 'Needs you'],
    ['Checkout UI', 'working', 'Working'],
    ['E2E checkout tests', 'held', 'Held'],
  ] as const) {
    const row = threadRow(page, title);
    await expect(row.locator('.sub-status')).toHaveAttribute('data-status', status);
    await expect(row.locator('.sub-status')).toHaveAttribute('title', word);
  }
  const colour = (title: string) =>
    threadRow(page, title)
      .locator('.sub-status')
      .evaluate((element) => getComputedStyle(element).color);
  expect(await colour('Cart totals service')).not.toBe(await colour('E2E checkout tests'));
  await expect(sidebar(page).getByRole('list', { name: /^Threads of/ })).toHaveCount(0);
  await expect(project(page).locator('.parent-mark')).toHaveCount(0);
  await expect(sidebar(page).getByRole('button', { name: / done/ })).toHaveCount(0);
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

test('the working status spins, and holds still for reduced motion', async ({ page }) => {
  const arc = threadRow(page, 'Checkout UI').locator(".sub-status[data-status='working'] > svg");
  const spin = () => arc.evaluate((element) => getComputedStyle(element).animationName);
  await expect(arc).toHaveCount(1);
  expect(await spin()).toBe('rot');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await spin()).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await spin()).toBe('rot');
  const still = threadRow(page, 'E2E checkout tests').locator('.sub-status > svg');
  expect(await still.evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
});

test('only an indented thread draws a line, and hover colours the title without a fill', async ({
  page,
}) => {
  const plain = threadRow(page, 'Fix flaky login spec');
  const drawn = (row: typeof plain, pseudo: string) =>
    row.evaluate((element, which) => getComputedStyle(element, which).borderLeftWidth, pseudo);
  expect(await drawn(plain, '::after')).toBe('0px');
  expect(await drawn(threadRow(page, 'Checkout UI').locator('.row-open'), '::before')).toBe('0px');
  const ownBorder = (row: typeof plain) =>
    row.evaluate((element) => getComputedStyle(element).borderLeftWidth);
  expect(await ownBorder(plain)).toBe('0px');
  expect(await ownBorder(threadRow(page, 'Checkout UI'))).toBe('1px');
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
  for (const target of [rowButton(page, 'Fix flaky login spec'), rowButton(page, 'Checkout UI')]) {
    expect(await target.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer');
  }
  expect(
    await project(page)
      .locator('.proj-head')
      .evaluate((element) => getComputedStyle(element).cursor),
  ).toBe('pointer');
});

test('a thread row stays one line, with its mark after the title', async ({ page }) => {
  for (const title of ['Payments API v2', 'Checkout UI']) {
    const row = threadRow(page, title);
    await expect(row.locator('.status-mark')).toHaveCount(0);
    const [rowBox, markBox, titleBox] = [
      (await row.boundingBox())!,
      (await row.locator('.sub-status').boundingBox())!,
      (await row.locator('.tt').boundingBox())!,
    ];
    expect(rowBox.height).toBeLessThanOrEqual(30);
    expect(markBox.x).toBeGreaterThanOrEqual(titleBox.x);
    expect(
      Math.abs(markBox.y + markBox.height / 2 - (titleBox.y + titleBox.height / 2)),
    ).toBeLessThan(2);
  }
});

test('a thread opens from its camp and its header leads back to the parent', async ({ page }) => {
  await rowButton(page, 'Cart totals service').click();
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText('Cart totals service');
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expect(threadRow(page, 'Cart totals service')).toHaveClass(/active/);
  await expectAccessible(page, 'header.chat-head');
  await crumb(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText(PARENT);
  await expect(crumb(page)).toHaveCount(0);
  await expect(header(page).locator('.sub-status')).toHaveCount(0);
});

test('search and History list threads flat, marked with their parent', async ({ page }) => {
  await sidebar(page).getByRole('searchbox').fill('Payments API');
  const found = sidebar(page).locator('.row', { hasText: 'Payments API v2' });
  await expect(found.locator('.parent-mark')).toHaveText(`↳ , thread of ${PARENT}`);
  await expect(found.locator('.status-mark')).toHaveAttribute('data-mark', 'review');
  await expect(found.locator('.row-open')).toHaveAccessibleDescription(/Ready for review/);
  const titleBox = (await found.locator('.tt').boundingBox())!;
  const markBox = (await found.locator('.parent-mark').boundingBox())!;
  expect(markBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
  await sidebar(page).getByRole('searchbox').fill('');
  await expect(campRows(page)).toHaveCount(7);
  await expect(project(page).locator('.parent-mark')).toHaveCount(0);

  await sidebar(page)
    .getByRole('tab', { name: /^History/ })
    .click();
  const archived = sidebar(page).locator('.row', { hasText: 'Old payments spike' });
  await expect(archived.locator('.parent-mark')).toHaveText(`↳ , thread of ${PARENT}`);
  await expect(archived.locator('.status-mark')).toHaveAttribute('data-mark', 'done');
  await expect(archived.locator('.row-open')).toHaveAccessibleDescription(/Done/);
});

test('search says what a chat whose parent was deleted was part of', async ({ page }) => {
  const search = sidebar(page).getByRole('searchbox');
  await search.fill('Search index');
  const orphan = sidebar(page).locator('.row', { hasText: 'Search index rebuild' });
  await expect(orphan.locator('.parent-mark')).toHaveText('· , was part of Catalog cleanup');

  await seedPlanApproval(parentId);
  const gone = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      response.url().endsWith(`/api/conversations/${parentId}`),
    { timeout: 20_000 },
  );
  const deleted = page.getByRole('status').filter({ hasText: `Deleted ${PARENT}` });
  const found = sidebar(page).locator('.row', { hasText: 'Checkout UI' });
  await search.fill('Checkout');
  await expect(found.locator('.parent-mark')).toHaveText(`↳ , thread of ${PARENT}`);
  await deleteFromMenu(page, PARENT);
  await expect(found.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  const marksSeen = await watchParentMarks(page, 'Checkout UI');
  expect((await gone).status()).toBe(204);
  await expect(deleted).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Could not delete' })).toHaveCount(0);
  await expect(rowButton(page, PARENT)).toHaveCount(0);
  await expect(found.locator('.parent-mark')).toHaveText(`· , was part of ${PARENT}`);
  expect(await marksSeen()).toEqual([`· , was part of ${PARENT}`]);
  await search.fill('');
  await expect(threadRow(page, 'Checkout UI')).toHaveCount(1);
});

test('the breadcrumb and the camp fit a phone', async ({ page }) => {
  await rowButton(page, 'Cart totals service').click();
  await expect(crumb(page)).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(crumb(page).getByRole('button', { name: `Back to ${PARENT}` })).toBeVisible();
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).click();
  await expect(threadRow(page, 'Cart totals service')).toBeVisible();
  await expect(campRows(page).locator('.status-mark').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('a focused thread that turns done stays until focus leaves it, then tucks', async ({
  page,
}) => {
  const run = { status: 'succeeded' };
  const [taxes] = await seedChats([{ title: 'Tax tables', projectIds: [projectId], run }]);
  await linkPieces(parentId, PARENT, [{ title: 'Tax tables', id: taxes!, run }]);
  await page.reload();
  await openChats(page);
  const fold = sidebar(page).getByRole('button', { name: /^\d+ done/ });
  const tucked = Number((await fold.textContent())?.match(/\d+/)?.[0]);
  const payments = rowButton(page, 'Payments API v2');
  await payments.focus();
  const db = openTestDb();
  try {
    await db.query(`UPDATE pr_watches SET pr_state = 'merged', phase = 'done'`);
  } finally {
    await db.end();
  }
  const paymentsId = await threadRow(page, 'Payments API v2').getAttribute('data-chat');
  await notifyChanged('conversation', paymentsId!);
  await expect(payments.getByRole('img', { name: 'Pull request merged' })).toBeVisible();
  await expect(payments).toBeFocused();
  await sidebar(page).getByRole('searchbox').focus();
  await expect(fold).toHaveText(new RegExp(`^${tucked + 1} done`));
  await expect(payments).toHaveCount(0);
});

test('the camp conversation counts in no roll-up and is never marked for review', async ({
  page,
}) => {
  const roll = project(page).locator('.proj-roll');
  await expect(roll).toHaveText('1 needs you · 1 working · 2 held · 1 ready for review');
  const [camp] = await seedChats([
    { title: 'Camp talk', projectIds: [projectId], run: { status: 'succeeded' }, unread: true },
  ]);
  await seedCampConversation(projectId, camp!);
  await page.reload();
  await openChats(page);
  const home = project(page).locator('li.row', { hasText: 'Camp talk' });
  await expect(home.locator('.status-mark')).toHaveAttribute('data-mark', 'quiet');
  await expect(home.locator('.row-word')).toHaveCount(0);
  await expect(roll).toHaveText('1 needs you · 1 working · 2 held · 1 ready for review');
});

test('New chat from Home or Sparks starts with no camp, even after a camp chat was open', async ({
  page,
}) => {
  const campSet: string[] = [];
  page.on('request', (request) => {
    const body = request.postData() ?? '';
    if (request.method() !== 'GET' && body.includes(projectId)) campSet.push(request.url());
  });
  const pages: Record<string, () => Promise<void>> = {
    Home: () =>
      page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Home/ }).click(),
    Sparks: () => openFromMore(page, 'Sparks'),
  };
  for (const [name, open] of Object.entries(pages)) {
    await openChats(page);
    await rowButton(page, 'Cart totals service').click();
    await expect(header(page).getByRole('heading', { level: 1 })).toHaveText('Cart totals service');
    await open();
    await expect(sidebar(page)).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Shift+O');
    await expect(page.locator('.chat-title')).toHaveText('New chat');
    await page.waitForTimeout(1_000);
    expect(campSet, name).toEqual([]);
    await expect(page.locator('.ctx-repo')).not.toContainText(PROJECT);
  }
});
