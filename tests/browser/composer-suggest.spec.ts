import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';

const TITLE = 'Fix the flaky sign-ins test';
const WORD_KEY = process.platform === 'darwin' ? 'Alt+ArrowRight' : 'Control+ArrowRight';
let base = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-suggest-')));
  mkdirSync(path.join(base, 'tests/browser'), { recursive: true });
  writeFileSync(path.join(base, 'tests/browser/sign-ins.spec.ts'), 'test');
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  const response = await page.request.post('/api/projects', { data: { rootPath: base } });
  const { id } = (await response.json()) as { id: string };
  await seedChats([{ title: TITLE, projectIds: [id], run: { status: 'running' } }]);
  await page.route('**/api/composer/phrases**', (route) =>
    route.fulfill({
      json: { phrases: [{ text: 'Run pnpm check and fix anything it reports', count: 3 }] },
    }),
  );
});

const message = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const ghost = (page: Page) => page.locator('.md-ghost');

async function openChat(page: Page): Promise<void> {
  await openChats(page);
  await page.getByRole('navigation', { name: 'Camps' }).getByText(TITLE).click();
  await expect(message(page)).toBeVisible();
}

test('Tab takes the rest of a project path and ⌘Z takes it back', async ({ page }) => {
  await openChat(page);
  await message(page).click();
  await page.keyboard.type('Fix tests/browser/sign-i');
  await expect(ghost(page)).toHaveText('ns.spec.ts');
  await expect(page.getByText('Suggestion available. Tab to accept.')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(message(page)).toHaveValue('Fix tests/browser/sign-ins.spec.ts');
  await expect(message(page)).toBeFocused();
  await expect(ghost(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(message(page)).toHaveValue('Fix tests/browser/sign-i');
});

test('Tab right after the caret leaves the end adds nothing', async ({ page }) => {
  await openChat(page);
  await message(page).click();
  await page.keyboard.type('run pnpm');
  await expect(ghost(page)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await expect(message(page)).toHaveValue('run pnpm');
});

test('a word key takes one word of a line you typed before', async ({ page }) => {
  await openChat(page);
  await message(page).click();
  await page.keyboard.type('run pnpm');
  await expect(ghost(page)).toHaveText(' check and fix anything it reports');
  await page.keyboard.press(WORD_KEY);
  await expect(message(page)).toHaveValue('run pnpm check');
  await expect(ghost(page)).toHaveText(' and fix anything it reports');
});

test('Esc drops the suggestion without stopping the running agent', async ({ page }) => {
  await openChat(page);
  const stops: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/stop\b/.test(request.url())) stops.push(request.url());
  });
  await message(page).click();
  await page.keyboard.type('run pnpm');
  await expect(ghost(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ghost(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue('run pnpm');
  await page.waitForTimeout(300);
  expect(stops).toEqual([]);
  await page.keyboard.type(' c');
  await expect(ghost(page)).toHaveText('heck and fix anything it reports');
});

test('without a suggestion Tab moves focus, and an open slash menu keeps Tab', async ({ page }) => {
  await openChat(page);
  await message(page).click();
  await page.keyboard.type('nothing matches this');
  await expect(ghost(page)).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(message(page)).not.toBeFocused();
  await message(page).fill('');
  await message(page).click();
  await page.keyboard.type('/mo');
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(ghost(page)).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(message(page)).toHaveValue(/^\/model/);
  await expect(message(page)).toBeFocused();
});

test('Suggest as I type off shows no suggestions', async ({ page }) => {
  await page.request.patch('/api/profile', { data: { suggestAsYouType: false } });
  await openChat(page);
  await message(page).click();
  await page.keyboard.type('run pnpm');
  await page.waitForTimeout(300);
  await expect(ghost(page)).toHaveCount(0);
});
