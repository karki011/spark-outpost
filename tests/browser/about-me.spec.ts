import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './rail-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('a preference said in a chat is remembered, then edited, removed and restored in Settings → Memory', async ({
  page,
}) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('I prefer short answers');
  await input.press('Enter');
  await expect(page.locator('.md', { hasText: 'You wrote: "I prefer short answers"' })).toBeVisible(
    { timeout: 15_000 },
  );

  const note = page.locator('.about-me-note');
  await expect(note).toContainText('Remembered');
  await expect(note).toContainText('I prefer short answers');
  await expect(note.getByRole('button', { name: /^Undo remembering/ })).toBeVisible();
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible();
  await expect(note).toHaveCount(1);

  await page.reload();
  await expect(note).toContainText('I prefer short answers');
  await expect(note).toHaveCount(1);

  await clickSettings(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const memory = page.getByRole('dialog', { name: 'Memory' });
  const lines = memory.getByRole('list', { name: 'About me' }).getByRole('listitem');
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText('I prefer short answers');
  await expect(lines.getByRole('button', { name: /^From the chat “/ })).toBeVisible();
  await expect(memory.getByText('22 of 1,500 characters')).toBeVisible();

  await memory.getByRole('button', { name: 'Edit “I prefer short answers”' }).click();
  const field = memory.getByRole('textbox', { name: 'Edit “I prefer short answers”' });
  await expect(field).toBeFocused();
  await field.press('Escape');
  await expect(memory).toBeVisible();
  await expect(memory.getByRole('button', { name: 'Edit “I prefer short answers”' })).toBeFocused();

  await page.keyboard.press('Enter');
  await field.fill('I prefer `short` answers');
  await field.press('Enter');
  const edited = memory.getByRole('button', { name: 'Edit “I prefer `short` answers”' });
  await expect(edited).toBeFocused();
  await expect(lines.locator('code')).toHaveText('short');
  await expect(lines).toContainText('You wrote this');

  await memory.getByRole('button', { name: 'Remove “I prefer `short` answers”' }).click();
  await expect(lines).toHaveText(/Removed\. Spark won’t learn this again from a chat\./);
  const undo = memory.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  expect((await (await page.request.get('/api/about-me')).json()).lines).toEqual([]);

  await undo.press('Enter');
  await expect(edited).toBeFocused();
  await expect(memory.getByText(/^Removed\./)).toHaveCount(0);
  const saved = await (await page.request.get('/api/about-me')).json();
  expect(saved.lines).toMatchObject([{ text: 'I prefer `short` answers', source: 'you' }]);
});

test('Undo on the chat note forgets the line without blocking it', async ({ page }) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Remember that I use pnpm');
  await input.press('Enter');
  const note = page.locator('.about-me-note');
  await expect(note).toContainText('Remembered', { timeout: 15_000 });
  await expect(note).toContainText('I use pnpm');

  await note.getByRole('button', { name: 'Undo remembering “I use pnpm”' }).click();
  await expect(note).toHaveText('Not remembered');
  await expect(note.getByRole('button')).toHaveCount(0);
  expect((await (await page.request.get('/api/about-me')).json()).lines).toEqual([]);

  const added = await page.request.post('/api/about-me', { data: { text: 'I use pnpm' } });
  expect(added.status()).toBe(201);
});
