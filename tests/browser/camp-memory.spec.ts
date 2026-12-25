import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openDestination } from './command-menu.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

const PASTED = [
  '- Use pnpm, never npm',
  '- Start `pnpm mock:pay` before the checkout tests',
  '- Never edit anything in `legacy/`',
  '- Prices are stored in cents, in `src/money.ts`',
].join('\n');

let root: string;

const manifest = (script: string) =>
  writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@10.1.0', scripts: { test: script } }),
  );

async function shoot(page: Page, name: string): Promise<void> {
  const folder = process.env.SPARK_MEMORY_SHOTS;
  if (!folder) return;
  await page.screenshot({ path: path.join(folder, `${name}.png`), animations: 'disabled' });
}

async function camps(names: readonly string[]): Promise<void> {
  const db = openTestDb();
  try {
    for (const [index, name] of names.entries()) {
      await db.query(
        'INSERT INTO projects (id, workspace_id, name, root_path) SELECT $1, id, $2, $3 FROM workspaces LIMIT 1',
        [randomUUID(), name, index === 0 ? root : `${root}-${index}`],
      );
    }
  } finally {
    await db.end();
  }
}

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  root = await mkdtemp(path.join(tmpdir(), 'camp-briefing-'));
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const box = (page: Page) => page.getByRole('textbox', { name: 'Add to this briefing' });
const sentence = (page: Page, name: RegExp) =>
  page.locator('.cb-sentence').filter({ hasText: name });

test('a camp gets a briefing from pasted lines, edited and removed in place', async ({ page }) => {
  await camps(['storefront', 'atlas']);
  await openChats(page);
  await openDestination(page, 'Memory');
  await page.getByRole('button', { name: 'storefront, nothing written yet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'storefront' })).toBeVisible();
  await box(page).fill(`${PASTED}\n${'Refunds are slow. '.repeat(13)}`);
  await expect(page.getByText('That is over 200 characters.')).toBeVisible();
  await shoot(page, 'paste');
  await page.getByRole('button', { name: 'Split it' }).click();
  await expect(page.getByText('That is over 200 characters.')).toHaveCount(0);
  await box(page).fill(PASTED);
  await page.getByRole('button', { name: 'Add 4 lines' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
  await expect(page.getByText('4 of 20 lines')).toBeVisible();
  await expect(page.locator('.cb-part').filter({ hasText: 'Never' }).first()).toContainText(
    'Never edit anything in legacy/.',
  );

  const prices = sentence(page, /Prices are stored/);
  await prices.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: 'About this sentence' })).toContainText(
    'You wrote this',
  );
  await shoot(page, 'briefing');
  const axe = await new AxeBuilder({ page }).include('.cb').analyze();
  expect(axe.violations).toEqual([]);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Edit this sentence' });
  await expect(field).toBeFocused();
  await field.fill('Prices are stored in pence');
  await shoot(page, 'edit');
  await field.press('Enter');
  await expect(sentence(page, /in pence/)).toBeFocused();

  await sentence(page, /in pence/).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(sentence(page, /in pence/)).toHaveCount(0);
  await expect(page.getByText('3 of 20 lines')).toBeVisible();

  await page.getByRole('button', { name: 'storefront, open another camp' }).click();
  await page.getByRole('menuitemradio', { name: 'atlas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await page.getByRole('button', { name: 'Memory', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'storefront, 3 lines' })).toBeVisible();
});

test('a fact from package.json is told only after Add, and pauses when the file changes', async ({
  page,
}) => {
  await manifest('vitest');
  await camps(['storefront']);
  await openChats(page);
  await openDestination(page, 'Memory');
  await page
    .getByRole('button', { name: /^storefront/ })
    .last()
    .click();
  await expect(page.locator('.cb-sentence')).toHaveCount(0);
  await page.getByRole('button', { name: /^Add: .*test script/ }).click();
  await expect(sentence(page, /test script/)).toBeVisible();
  await manifest('jest');
  await page.getByRole('button', { name: 'Memory', exact: true }).last().click();
  await page.getByRole('button', { name: 'storefront, 1 line' }).click();
  await expect(sentence(page, /test script/)).toContainText('Paused');
  await sentence(page, /test script/).click();
  await expect(page.getByText('package.json no longer says this')).toBeVisible();
  await shoot(page, 'paused');
});

test('fifty camps stay four cards and a search', async ({ page }) => {
  await camps(Array.from({ length: 50 }, (_, index) => `project-${index + 1}`));
  await openChats(page);
  await openDestination(page, 'Memory');
  await expect(page.locator('.cbs-card')).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('project-37');
  await expect(page.locator('.cbs-card')).toHaveCount(1);
  await shoot(page, 'fifty');
  await page.locator('.cbs-card').click();
  await expect(page.getByRole('heading', { level: 1, name: 'project-37' })).toBeVisible();
});

test('a narrow window keeps the note under its sentence with nothing cut off', async ({ page }) => {
  await camps(['storefront']);
  await openChats(page);
  await openDestination(page, 'Memory');
  await page
    .getByRole('button', { name: /^storefront/ })
    .last()
    .click();
  await box(page).fill(PASTED);
  await page.getByRole('button', { name: 'Add 4 lines' }).click();
  await page.setViewportSize({ width: 760, height: 900 });
  await sentence(page, /Prices are stored/).click();
  await expect(page.getByRole('complementary', { name: 'About this sentence' })).toBeVisible();
  const overflow = await page
    .locator('.mem')
    .evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBe(0);
  await shoot(page, 'narrow');
});

test('“for this camp, remember …” saves to the chat’s one camp, and View opens its briefing', async ({
  page,
}) => {
  await camps(['storefront', 'atlas']);
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Say hello');
  await input.press('Enter');
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible({ timeout: 15_000 });

  await input.fill('For this camp, remember never edit legacy/');
  await input.press('Enter');
  await expect(page.locator('.composer .memory-note')).toContainText('isn’t in exactly one camp');
  await expect(input).toHaveValue('For this camp, remember never edit legacy/');

  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO conversation_projects (conversation_id, project_id, position)
       SELECT conversations.id, projects.id, 0 FROM conversations, projects
       WHERE projects.name = 'storefront' AND conversations.title <> ''`,
    );
  } finally {
    await db.end();
  }
  await page.reload();
  await input.fill('For this camp, remember never edit legacy/');
  await expect(page.locator('.composer .hint')).toHaveText(
    'Saves to storefront’s briefing · this camp only · no message is sent',
  );
  await input.press('Enter');
  const note = page.locator('.thread .memory-note');
  await expect(note).toContainText('Remembered for storefront');
  await shoot(page, 'chat');
  await note.getByRole('button', { name: /^View/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'storefront' })).toBeVisible();
  await sentence(page, /edit legacy/).click();
  await expect(page.getByRole('complementary', { name: 'About this sentence' })).toContainText(
    'You said this',
  );

  await openChats(page);
  await openDestination(page, 'Memory');
  await expect(page.getByRole('heading', { level: 1, name: 'Memory' })).toBeVisible();
});
