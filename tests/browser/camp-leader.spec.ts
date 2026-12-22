import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { seedCampConversation, seedChats } from './sidebar-seed.ts';
import { linkPieces, type Piece } from './threads-seed.ts';

const SHOTS = process.env.CAMP_LEADER_SHOTS ?? '';
const CAMP = 'storefront';
const OTHER_CAMP = 'depot';
const HOME_TITLE = 'Checkout rewrite';
const SKINS = { light: 'apricot', dark: 'graphite' } as const;

const PIECES: readonly Piece[] = [
  { title: 'Payments API v2', run: { status: 'succeeded' }, pullRequest: 412 },
  { title: 'Checkout UI', run: { status: 'running' } },
  { title: 'E2E checkout tests', started: false, startsAfter: ['Checkout UI'] },
];

test.use({ deviceScaleFactor: 2 });

let base = '';
let campId = '';
let juniperId = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-camp-leader-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function linkCamp(page: Page, name: string): Promise<string> {
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), name);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

async function makeSpark(page: Page, name: string, role: string, shape: string, color: string) {
  const created = await page.request.post('/api/teammates', {
    data: { name, role, face: { shape, color } },
  });
  expect(created.ok()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  campId = await linkCamp(page, CAMP);
  const otherId = await linkCamp(page, OTHER_CAMP);
  juniperId = await makeSpark(page, 'Juniper', 'Tech lead', 'round', 'moss');
  await makeSpark(page, 'Cedar', 'Reviewer', 'boxy', 'ember');
  const [home, depotChat, ...ids] = await seedChats([
    { title: HOME_TITLE, projectIds: [campId], run: { status: 'succeeded' } },
    { title: 'Stock sync', projectIds: [otherId], run: { status: 'succeeded' } },
    ...PIECES.map((piece) => ({ ...piece, projectIds: [campId] })),
  ]);
  if (!home || !depotChat) throw new Error('The chats were not seeded.');
  await seedCampConversation(campId, home);
  await linkPieces(
    home,
    HOME_TITLE,
    PIECES.map((piece, index) => ({ ...piece, id: ids[index]! })),
  );
  await openChats(page);
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const camp = (page: Page, name: string) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: name });
const campHeader = (page: Page, name: string) =>
  camp(page, name).getByRole('button', { name: new RegExp(`^${name}`) });
const faces = (page: Page, name: string) => camp(page, name).locator('li.row .rface');

async function openLeaderMenu(page: Page, name: string) {
  await campHeader(page, name).hover();
  await sidebar(page)
    .getByRole('button', { name: `Options for camp ${name}` })
    .click();
  const options = page.getByRole('menu', { name: `Options for camp ${name}` });
  await options.getByRole('menuitem', { name: /^Camp leader/ }).click();
  return page.getByRole('menu', { name: `Camp leader of ${name}` });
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

async function inEachTheme(page: Page, shot: (theme: string) => Promise<void>): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [theme, skin] of Object.entries(SKINS)) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await shot(theme);
  }
}

test('a camp gets a leader from its menu, shows it, and loses it again', async ({ page }) => {
  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveCount(0);
  await expect(faces(page, CAMP)).toHaveCount(0);

  const menu = await openLeaderMenu(page, CAMP);
  await expect(menu).toContainText('use Talk to… in a new chat');
  await expect(menu.getByRole('menuitemradio', { name: /^No leader/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await inEachTheme(page, async (theme) => {
    await expectAccessible(page, '[role="menu"]');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `leader-picker-${theme}.png`) });
  });
  await menu.getByRole('menuitemradio', { name: /^Juniper/ }).click();

  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveText('Led by Juniper');
  await expect(campHeader(page, CAMP)).toHaveAccessibleName(/Led by Juniper/);
  await expect(faces(page, CAMP)).toHaveCount(1);
  await expect(camp(page, OTHER_CAMP).locator('.proj-lead')).toHaveCount(0);
  await expect(faces(page, OTHER_CAMP)).toHaveCount(0);
  const saved = await page.request.get('/api/projects');
  const projects = (await saved.json()) as { id: string; campLeaderTeammateId: string | null }[];
  expect(projects.find((project) => project.id === campId)?.campLeaderTeammateId).toBe(juniperId);

  await sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${HOME_TITLE}`) }))
    .click();
  await expect(page.locator('header.chat-head .tm-head')).toHaveText('JuniperCamp leader');
  await expect(
    page.getByText('Juniper now leads this camp. Its instructions apply from the next turn.'),
  ).toBeVisible();

  await inEachTheme(page, async (theme) => {
    await expectAccessible(page, 'nav.side');
    if (!SHOTS) return;
    await page.screenshot({ path: path.join(SHOTS, `camp-with-leader-${theme}.png`) });
    await sidebar(page).screenshot({ path: path.join(SHOTS, `camp-rows-${theme}.png`) });
  });

  await page.reload();
  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveText('Led by Juniper');

  const again = await openLeaderMenu(page, CAMP);
  await expect(again.getByRole('menuitemradio', { name: /^Juniper/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await again.getByRole('menuitemradio', { name: /^No leader/ }).click();
  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveCount(0);
  await expect(faces(page, CAMP)).toHaveCount(0);
  await expect(page.locator('header.chat-head .tm-head')).toHaveCount(0);
  await inEachTheme(page, async (theme) => {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `camp-no-leader-${theme}.png`) });
  });
});

test('deleting the Spark that leads a camp leaves the camp with no leader', async ({ page }) => {
  const set = await page.request.put(`/api/projects/${campId}/camp-leader`, {
    data: { teammateId: juniperId },
  });
  expect(set.ok()).toBe(true);
  await page.reload();
  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveText('Led by Juniper');

  const removed = await page.request.delete(`/api/teammates/${juniperId}`, { data: {} });
  expect(removed.ok()).toBe(true);
  await page.reload();
  await expect(camp(page, CAMP).locator('.proj-lead')).toHaveCount(0);
  await expect(faces(page, CAMP)).toHaveCount(0);
  await sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${HOME_TITLE}`) }))
    .click();
  await expect(
    page.getByText('Juniper was deleted, so this camp has no leader now.'),
  ).toBeVisible();
});
