import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats, openSidebarFilter } from './navigation.ts';
import { seedCampConversation, seedChats } from './sidebar-seed.ts';
import { linkPieces } from './threads-seed.ts';

const PROJECT = 'storefront';
const CAMP = 'Camp conversation';
const LEAD = 'Island hover regression';

let base = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-nesting-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const project = (page: Page) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: PROJECT });
const rows = (page: Page) => project(page).locator('li.row[data-chat]');

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), PROJECT);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  const projectId = ((await created.json()) as { id: string }).id;
  const inProject = { projectIds: [projectId] };
  const [camp, lead, plain, campOne, leadOne, leadTwo] = await seedChats([
    { title: CAMP, ...inProject, run: { status: 'succeeded' } },
    { title: LEAD, ...inProject, run: { status: 'succeeded' } },
    { title: 'Read the release notes', ...inProject, run: { status: 'succeeded' } },
    { title: 'Invert the lead column', ...inProject, run: { status: 'succeeded' } },
    { title: 'Add the failing spec', ...inProject, run: { status: 'succeeded' } },
    { title: 'Repro on a paired device', ...inProject, run: { status: 'succeeded' } },
  ]);
  if (!camp || !lead || !plain || !campOne || !leadOne || !leadTwo) {
    throw new Error('The chats were not seeded.');
  }
  await seedCampConversation(projectId, camp);
  await linkPieces(camp, CAMP, [{ title: 'Invert the lead column', id: campOne }]);
  await linkPieces(lead, LEAD, [
    { title: 'Add the failing spec', id: leadOne },
    { title: 'Repro on a paired device', id: leadTwo },
  ]);
  await openChats(page);
  await expect(rows(page)).toHaveCount(3);
});

const titles = (page: Page) => rows(page).locator('.tt');
const rowButton = (page: Page, title: string) =>
  rows(page)
    .filter({ has: page.locator('.tt', { hasText: title }) })
    .locator('.row-open');

async function openThread(page: Page, title: string): Promise<void> {
  await openSidebarFilter(page);
  const search = sidebar(page).getByRole('searchbox');
  await search.fill(title);
  await rowButton(page, title).click();
  await search.fill('');
  await expect(page.locator('header.chat-head h1')).toHaveText(title);
}

test('lists the camp conversation, leads and plain chats, and no threads', async ({ page }) => {
  await expect(titles(page)).toHaveText([CAMP, LEAD, 'Read the release notes']);
  await expect(project(page).locator('.proj-head .c')).toHaveText('2');
  await expect(rowButton(page, LEAD)).toHaveAccessibleName(LEAD);
  await expect(rowButton(page, LEAD).locator('.status-mark')).toHaveCount(1);
});

test('stays accessible without thread rows', async ({ page }) => {
  const results = await new AxeBuilder({ page })
    .include('nav.side')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});

test('an open thread makes the chat that started it the current row', async ({ page }) => {
  await openThread(page, 'Add the failing spec');
  await expect(titles(page)).toHaveText([CAMP, LEAD, 'Read the release notes']);
  await expect(rowButton(page, LEAD)).toHaveAttribute('aria-current', 'page');
  await expect(rowButton(page, CAMP)).not.toHaveAttribute('aria-current', 'page');
});

test('a pinned thread keeps a row that names its parent', async ({ page }) => {
  await openSidebarFilter(page);
  const search = sidebar(page).getByRole('searchbox');
  await search.fill('Add the failing spec');
  await rowButton(page, 'Add the failing spec').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await search.fill('');
  const expected = [CAMP, 'Add the failing spec', LEAD, 'Read the release notes'];
  await expect(titles(page)).toHaveText(expected);
  await expect(rowButton(page, 'Add the failing spec')).toHaveAccessibleName(
    new RegExp(`thread of ${LEAD}`),
  );
  await project(page).locator('.proj-head').click();
  await expect(project(page).locator('.pbody')).toHaveAttribute('inert', '');
  await project(page).locator('.proj-head').click();
  await expect(titles(page)).toHaveText(expected);
  await expect(sidebar(page).locator('.pinned-chats')).toHaveCount(0);
});

test('a selected chat only shows a row background on hover', async ({ page }) => {
  const row = rows(page).filter({ hasText: 'Read the release notes' });
  await row.locator('.row-open').click();
  await expect(row).toHaveClass(/active/);
  await page.mouse.move(0, 0);
  const clear = 'rgba(0, 0, 0, 0)';
  await expect(row).toHaveCSS('background-color', clear);
  await expect(row).toHaveCSS('border-left-width', '0px');
  await row.hover();
  await expect(row).not.toHaveCSS('background-color', clear);
  await page.mouse.move(0, 0);
  await expect(row).toHaveCSS('background-color', clear);
});
