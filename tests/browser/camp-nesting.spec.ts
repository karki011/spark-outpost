import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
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
  const fold = project(page).locator('button.camp-done');
  await expect(fold).toHaveText(/4 done/);
  await fold.click();
  await expect(rows(page)).toHaveCount(6);
});

test('puts every thread under the chat that started it @nesting', async ({ page }) => {
  await expect(rows(page)).toHaveText([
    new RegExp(CAMP),
    /Invert the lead column/,
    new RegExp(LEAD),
    /Add the failing spec/,
    /Repro on a paired device/,
    /Read the release notes/,
  ]);
});

test('indents the threads and leaves the leads and plain chats alone', async ({ page }) => {
  await expect(rows(page).filter({ hasText: 'Invert the lead column' })).toHaveClass(/nested/);
  await expect(rows(page).filter({ hasText: 'Add the failing spec' })).toHaveClass(/nested/);
  await expect(rows(page).filter({ hasText: new RegExp(LEAD) })).not.toHaveClass(/nested/);
  await expect(rows(page).filter({ hasText: 'Read the release notes' })).not.toHaveClass(/nested/);
});

test('names the parent of an indented thread for a screen reader', async ({ page }) => {
  const thread = rows(page).filter({ hasText: 'Add the failing spec' }).locator('.row-open');
  await expect(thread).toHaveAccessibleName(`Add the failing spec, thread of ${LEAD}`);
  const lead = rows(page)
    .filter({ hasText: new RegExp(LEAD) })
    .first()
    .locator('.row-open');
  await expect(lead).toHaveAccessibleName(LEAD);
});

test('stays accessible with the camp nested', async ({ page }) => {
  const results = await new AxeBuilder({ page })
    .include('nav.side')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});

test('gives a lead the same status word as its threads, with one mark', async ({ page }) => {
  const lead = rows(page)
    .filter({ hasText: new RegExp(LEAD) })
    .getByRole('button')
    .first();
  await expect(lead).toHaveAccessibleDescription(/^Done/);
  await expect(lead.locator('.status-mark')).toHaveCount(1);
  await expect(lead.locator('.row-word')).toHaveCount(0);

  const piece = rows(page).filter({ hasText: 'Add the failing spec' }).getByRole('button').first();
  await expect(piece).toHaveAccessibleDescription(/^Done/);
  await expect(piece.locator('.status-mark')).toHaveCount(0);
  await expect(piece.locator('.row-word')).toHaveCount(1);
});
