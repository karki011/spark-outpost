import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';

const TITLE = 'Tidy the login fix';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: TITLE }]);
});

const message = (page: Page) => page.getByRole('textbox', { name: 'Message' });

async function openChat(page: Page): Promise<void> {
  await openChats(page);
  await page.getByRole('navigation', { name: 'Camps' }).getByText(TITLE).click();
  await expect(message(page)).toBeVisible();
}

test('Polish shows a rewrite that Use this puts in the box and ⌘Z takes back', async ({ page }) => {
  await openChat(page);
  const polish = page.getByRole('button', { name: /^Polish draft/ });
  await expect(polish).toBeDisabled();
  await message(page).fill('make the login thing work');
  await polish.click();
  await expect(page.getByText('Not sent · not in the chat')).toBeVisible();
  await expect(page.getByText('Polished: make the login thing work')).toBeVisible();
  const use = page.getByRole('button', { name: 'Use this' });
  await expect(use).toBeFocused();
  await use.press('Enter');
  await expect(message(page)).toHaveValue('Polished: make the login thing work');
  await expect(message(page)).toBeFocused();
  await expect(page.locator('.chat-turn, .md', { hasText: 'Polished:' })).toHaveCount(0);
  await message(page).press('ControlOrMeta+z');
  await expect(message(page)).toHaveValue('make the login thing work');
});

test('⌃⌘P polishes and Keep mine leaves the draft alone', async ({ page }) => {
  await openChat(page);
  await message(page).fill('keep my words');
  await message(page).press('Control+Meta+p');
  const keep = page.getByRole('button', { name: 'Keep mine' });
  await expect(keep).toBeVisible();
  await keep.click();
  await expect(page.getByText('Not sent · not in the chat')).toHaveCount(0);
  await expect(message(page)).toHaveValue('keep my words');
  await expect(message(page)).toBeFocused();
});

test('a draft holding a secret is never sent to the polisher', async ({ page }) => {
  await openChat(page);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/composer/polish')) sent.push(request.url());
  });
  await message(page).fill('deploy with ghp_abcdefghijklmnopqrstuvwxyz0123 please');
  await page.getByRole('button', { name: /^Polish draft/ }).click();
  await expect(page.getByText(/looks like it holds a secret/)).toBeVisible();
  expect(sent).toEqual([]);
});

test('typing while the result shows keeps your draft, and an undo does not bring it back', async ({
  page,
}) => {
  await openChat(page);
  await message(page).fill('first words');
  await page.getByRole('button', { name: /^Polish draft/ }).click();
  await expect(page.getByRole('button', { name: 'Use this' })).toBeFocused();
  await page.keyboard.type('! more');
  await expect(page.getByText('Not sent · not in the chat')).toHaveCount(0);
  await expect(message(page)).toHaveValue('first words! more');
  await expect(page.getByRole('button', { name: /^Polish again/ })).toBeVisible();
  await message(page).press('ControlOrMeta+z');
  await expect(page.getByText('Not sent · not in the chat')).toHaveCount(0);
});

test('Regenerate asks again for the same draft', async ({ page }) => {
  await openChat(page);
  await message(page).fill('try twice');
  await page.getByRole('button', { name: /^Polish draft/ }).click();
  await expect(page.getByText('Polished: try twice')).toBeVisible();
  const asked = page.waitForRequest((request) => request.url().includes('/api/composer/polish'));
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await asked;
  await expect(page.getByRole('button', { name: 'Use this' })).toBeFocused();
  await expect(message(page)).toHaveValue('try twice');
});

test('Space presses the focused panel buttons instead of typing', async ({ page }) => {
  await openChat(page);
  await message(page).fill('space keys');
  await page.getByRole('button', { name: /^Polish draft/ }).click();
  await expect(page.getByRole('button', { name: 'Use this' })).toBeFocused();
  await page.getByRole('button', { name: 'Regenerate' }).focus();
  const asked = page.waitForRequest((request) => request.url().includes('/api/composer/polish'));
  await page.keyboard.press('Space');
  await asked;
  await expect(page.getByRole('button', { name: 'Use this' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(message(page)).toHaveValue('Polished: space keys');
});

test('pasting while the result shows puts the text in your draft', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openChat(page);
  await message(page).fill('paste here');
  await page.getByRole('button', { name: /^Polish draft/ }).click();
  await expect(page.getByRole('button', { name: 'Use this' })).toBeFocused();
  await page.evaluate(() => navigator.clipboard.writeText(' and more'));
  await page.keyboard.press('ControlOrMeta+v');
  await expect(message(page)).toHaveValue('paste here and more');
  await expect(page.getByText('Not sent · not in the chat')).toHaveCount(0);
});
