import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './rail-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('a preference said in a chat is remembered, then edited and removed in the Settings → Memory editor', async ({
  page,
}) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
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
  const editor = memory.getByRole('textbox', { name: 'About me' });
  const save = memory.getByRole('button', { name: 'Save' });
  await expect(editor).toHaveValue('I prefer short answers');
  await expect(memory.getByText('22 of 1,500 characters')).toBeVisible();
  await expect(save).toBeDisabled();

  await editor.focus();
  await editor.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await page.keyboard.type('\n## Tools\n- Run `pnpm check` first');
  await expect(memory.getByText('52 of 1,500 characters')).toBeVisible();
  await expect(memory.locator('.mdm-code')).toHaveText('pnpm check');
  await expect(memory.getByRole('button', { name: 'Revert' })).toBeVisible();
  await save.click();
  await expect(memory.getByRole('status')).toHaveText('Saved');
  const text = 'I prefer short answers\n## Tools\nRun `pnpm check` first';
  await expect(editor).toHaveValue(text);

  await page.reload();
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  await expect(editor).toHaveValue(text);
  const kept = await (await page.request.get('/api/about-me')).json();
  expect(kept.lines).toMatchObject([
    { text: 'I prefer short answers', kind: 'line', source: 'chat' },
    { text: '## Tools', kind: 'heading', source: 'you' },
    { text: 'Run `pnpm check` first', kind: 'line', source: 'you' },
  ]);

  await editor.fill('## Tools\nRun `pnpm check` first');
  await editor.press('ControlOrMeta+s');
  await expect(memory.getByRole('status')).toHaveText('Saved');
  await expect(memory).toBeVisible();
  const after = await (await page.request.get('/api/about-me')).json();
  expect(after.text).toBe('## Tools\nRun `pnpm check` first');
  expect(after.lines.map((line: { text: string }) => line.text)).not.toContain(
    'I prefer short answers',
  );
});

test('Undo on the chat note forgets the line without blocking it', async ({ page }) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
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

  await page.getByRole('button', { name: 'New thread' }).first().click();
  await input.fill('Remember that I use pnpm');
  await input.press('Enter');
  await expect(note).toContainText('Remembered', { timeout: 15_000 });
  const again = await (await page.request.get('/api/about-me')).json();
  expect(again.lines).toMatchObject([{ text: 'I use pnpm', source: 'chat' }]);
});
