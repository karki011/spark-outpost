import { openDestination } from './command-menu.ts';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats, openFromMore, openSidebarFilter } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import {
  notifyChanged,
  seedCampConversation,
  seedChats,
  type SeedApproval,
} from './sidebar-seed.ts';
import { linkPieces, seedChatTurn, seedPlanApproval, type Piece } from './threads-seed.ts';

const SHOT = process.env.THREADS_SHOT ?? '';
const LEAD_SHOT = process.env.THREADS_LEAD_SHOT ?? '';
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
  await expect(campRows(page)).toHaveCount(3);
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

const filter = (page: Page) => sidebar(page).getByRole('searchbox');

async function search(page: Page, text: string): Promise<void> {
  if (!(await filter(page).isVisible())) await openSidebarFilter(page);
  await filter(page).fill(text);
}

async function openThread(page: Page, title: string): Promise<void> {
  await search(page, title);
  await rowButton(page, title).click();
  await filter(page).fill('');
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText(title);
}

async function deleteFromMenu(page: Page, title: string): Promise<void> {
  await rowButton(page, title).hover();
  await sidebar(page)
    .getByRole('button', { name: `Options for ${title}` })
    .click();
  const menu = page.getByRole('menu', { name: `Options for ${title}` });
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  await menu.getByRole('menuitem', { name: 'Confirm delete' }).click();
}

async function inDatabase(sql: string): Promise<void> {
  const db = openTestDb();
  try {
    await db.query(sql);
  } finally {
    await db.end();
  }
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

test('threads have no rows of their own, and the camp conversation says one needs you', async ({
  page,
}) => {
  await expect(campRows(page).locator('.tt')).toHaveText([
    PARENT,
    'Fix flaky login spec',
    'Search index rebuild',
  ]);
  const parent = rowButton(page, PARENT);
  await expect(parent.locator('.status-mark')).toHaveAttribute('data-mark', 'needs');
  await expect(parent).toHaveAccessibleDescription(/1 thread needs you/);
  await expect(parent).toHaveAttribute('title', /1 thread needs you/);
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

test('a folded camp lists the camp conversation in place of its threads', async ({ page }) => {
  await project(page).locator('.proj-head').click();
  const busy = project(page).locator('.pbusy-row');
  await expect(busy.filter({ hasText: PARENT })).toHaveText(
    `${PARENT}, Needs you · 1 thread needs you, 1 thread working`,
  );
  await expect(busy.filter({ hasText: 'Checkout UI' })).toHaveCount(0);
});

test('every thread can still be found by search, with its status mark named', async ({ page }) => {
  for (const [title, mark, word] of [
    ['Payments API v2', 'review', 'Ready for review'],
    ['Cart totals service', 'needs', 'Needs you'],
    ['Checkout UI', 'working', 'Working'],
    ['E2E checkout tests', 'held', 'Held'],
  ] as const) {
    await search(page, title);
    await expect(rowButton(page, title).locator('.status-mark')).toHaveAttribute('data-mark', mark);
    await expect(rowButton(page, title)).toHaveAttribute('title', new RegExp(word));
    await expect(rowButton(page, title)).toHaveAccessibleDescription(new RegExp(word));
  }
});

test('the working mark pulses, and holds still for reduced motion', async ({ page }) => {
  await search(page, 'checkout');
  const dot = threadRow(page, 'Checkout UI').locator(".status-mark[data-mark='working'] > svg");
  const pulse = () => dot.evaluate((element) => getComputedStyle(element).animationName);
  await expect(dot).toHaveCount(1);
  expect(await pulse()).toBe('status-mark-pulse');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await pulse()).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const still = threadRow(page, 'E2E checkout tests').locator('.status-mark > svg');
  expect(await still.evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
});

test('chat rows have no borders and highlight on hover', async ({ page }) => {
  const plain = threadRow(page, 'Fix flaky login spec');
  const drawn = (row: typeof plain, pseudo: string) =>
    row.evaluate((element, which) => getComputedStyle(element, which).borderLeftWidth, pseudo);
  expect(await drawn(plain, '::after')).toBe('0px');
  expect(
    await drawn(threadRow(page, 'Search index rebuild').locator('.row-open'), '::before'),
  ).toBe('0px');
  const ownBorder = (row: typeof plain) =>
    row.evaluate((element) => getComputedStyle(element).borderLeftWidth);
  expect(await ownBorder(plain)).toBe('0px');
  expect(await ownBorder(threadRow(page, 'Search index rebuild'))).toBe('0px');
  await expect(sidebar(page).locator('.chat-glyph')).toHaveCount(0);
  await page.mouse.move(0, 0);
  const fill = () => plain.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect.poll(fill).toBe('rgba(0, 0, 0, 0)');
  await rowButton(page, 'Fix flaky login spec').hover();
  await expect.poll(fill).not.toBe('rgba(0, 0, 0, 0)');
  for (const target of [
    rowButton(page, 'Fix flaky login spec'),
    rowButton(page, 'Search index rebuild'),
  ]) {
    expect(await target.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer');
  }
  expect(
    await project(page)
      .locator('.proj-head')
      .evaluate((element) => getComputedStyle(element).cursor),
  ).toBe('pointer');
});

test('a chat row stays one line, with its mark after the title', async ({ page }) => {
  for (const title of ['Fix flaky login spec', 'Search index rebuild']) {
    const row = threadRow(page, title);
    await expect(row.locator('.status-mark')).toHaveCount(1);
    const [rowBox, markBox, titleBox] = [
      (await row.boundingBox())!,
      (await row.locator('.status-mark').boundingBox())!,
      (await row.locator('.tt').boundingBox())!,
    ];
    expect(rowBox.height).toBeLessThanOrEqual(30);
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(markBox.x + 1);
    expect(
      Math.abs(markBox.y + markBox.height / 2 - (titleBox.y + titleBox.height / 2)),
    ).toBeLessThan(2);
  }
});

test('an open thread marks its camp conversation, and its header leads back there', async ({
  page,
}) => {
  await openThread(page, 'Cart totals service');
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expect(rowButton(page, PARENT)).toHaveAttribute('aria-current', 'page');
  await expect(sidebar(page).locator('.row-open[aria-current]')).toHaveCount(1);
  await expectAccessible(page, 'header.chat-head');
  await crumb(page)
    .getByRole('button', { name: `Back to ${PARENT}` })
    .click();
  await expect(header(page).getByRole('heading', { level: 1 })).toHaveText(PARENT);
  await expect(crumb(page)).toHaveCount(0);
  await expect(header(page).locator('.sub-status')).toHaveCount(0);
});

test('search and History list threads flat, marked with their parent', async ({ page }) => {
  await search(page, 'Payments API');
  const found = sidebar(page).locator('.row', { hasText: 'Payments API v2' });
  await expect(found.locator('.parent-mark')).toHaveText(`↳ , thread of ${PARENT}`);
  await expect(found.locator('.status-mark')).toHaveAttribute('data-mark', 'review');
  await expect(found.locator('.row-open')).toHaveAccessibleDescription(/Ready for review/);
  const titleBox = (await found.locator('.tt').boundingBox())!;
  const markBox = (await found.locator('.parent-mark').boundingBox())!;
  expect(markBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
  await search(page, '');
  await expect(campRows(page)).toHaveCount(3);
  await expect(project(page).locator('.parent-mark')).toHaveCount(0);

  await sidebar(page).getByRole('button', { name: 'History', exact: true }).click();
  const archived = sidebar(page).locator('.row', { hasText: 'Old payments spike' });
  await expect(archived.locator('.parent-mark')).toHaveText(`↳ , thread of ${PARENT}`);
  await expect(archived.locator('.status-mark')).toHaveAttribute('data-mark', 'done');
  await expect(archived.locator('.row-open')).toHaveAccessibleDescription(/Done/);
});

test('search says what a chat whose parent was deleted was part of', async ({ page }) => {
  await search(page, 'Search index');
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
  await search(page, 'Checkout');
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
  await search(page, '');
  await expect(threadRow(page, 'Checkout UI')).toHaveCount(1);
});

test('the breadcrumb and the camp fit a phone', async ({ page }) => {
  await openThread(page, 'Cart totals service');
  await expect(crumb(page)).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(crumb(page).getByRole('button', { name: `Back to ${PARENT}` })).toBeVisible();
  await expect(header(page).locator('.sub-status')).toHaveText('Needs you');
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).click();
  await expect(threadRow(page, PARENT)).toBeVisible();
  await expect(threadRow(page, PARENT).locator('.status-mark')).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('a focused chat that turns done stays until focus leaves it, then tucks', async ({ page }) => {
  const run = { status: 'succeeded' };
  await seedChats([{ title: 'Tax tables', projectIds: [projectId], run }]);
  await inDatabase(`UPDATE threads SET parent_conversation_id = NULL WHERE conversation_id =
    (SELECT id FROM conversations WHERE title = 'Payments API v2')`);
  await page.reload();
  await openChats(page);
  const fold = sidebar(page).getByRole('button', { name: /^\d+ done/ });
  const tucked = Number((await fold.textContent())?.match(/\d+/)?.[0]);
  const payments = rowButton(page, 'Payments API v2');
  await payments.focus();
  await inDatabase(`UPDATE pr_watches SET pr_state = 'merged', phase = 'done'`);
  const paymentsId = await threadRow(page, 'Payments API v2').getAttribute('data-chat');
  await notifyChanged('conversation', paymentsId!);
  await expect(payments.getByRole('img', { name: 'Pull request merged' })).toBeVisible();
  await expect(payments).toBeFocused();
  await sidebar(page).getByRole('button', { name: 'Group sessions' }).focus();
  await expect(fold).toHaveText(new RegExp(`^${tucked + 1} done`));
  await expect(payments).toHaveCount(0);
});

test('a parent reads Working while its threads work, and a held thread running a turn does too', async ({
  page,
}) => {
  const parent = threadRow(page, PARENT);
  await expect(parent.locator('.status-mark')).toHaveAttribute('data-mark', 'needs');
  const waitingId = `(SELECT id FROM conversations WHERE title = 'Cart totals service')`;
  await inDatabase(`UPDATE threads SET settled_at = now(), settled_by = 'user'
    WHERE conversation_id = ${waitingId}`);
  const db = openTestDb();
  const held = await db.query<{ id: string }>(
    `SELECT id FROM conversations WHERE title = 'E2E checkout tests'`,
  );
  await db.end();
  const turn = await seedChatTurn(held.rows[0]!.id, 'Use the new totals.', 'On it.');
  await inDatabase(`UPDATE runs SET status = 'running', finished_at = NULL
    WHERE id = '${turn.runId}'`);
  await notifyChanged('conversation', parentId);

  await expect(parent.locator('.status-mark')).toHaveAttribute('data-mark', 'working');
  const open = rowButton(page, PARENT);
  await expect(open).toHaveAccessibleDescription(/Working\. 2 threads working/);
  await expect(open).toHaveAttribute('title', /Working · 2 threads working/);
  await expect(project(page).locator('.proj-roll')).toHaveText(
    '2 working · 1 held · 1 ready for review',
  );
  if (LEAD_SHOT) await sidebar(page).screenshot({ path: LEAD_SHOT });
  await search(page, 'E2E checkout');
  await expect(rowButton(page, 'E2E checkout tests').locator('.status-mark')).toHaveAttribute(
    'data-mark',
    'working',
  );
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
    Home: () => openDestination(page, 'Home'),
    Sparks: () => openFromMore(page, 'Sparks'),
  };
  for (const [name, open] of Object.entries(pages)) {
    await openChats(page);
    await rowButton(page, PARENT).click();
    await expect(header(page).getByRole('heading', { level: 1 })).toHaveText(PARENT);
    await open();
    await expect(sidebar(page)).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Shift+O');
    await expect(page.locator('.chat-title')).toHaveText('New chat');
    await page.waitForTimeout(1_000);
    expect(campSet, name).toEqual([]);
    await expect(page.locator('.ctx-repo')).not.toContainText(PROJECT);
  }
});
