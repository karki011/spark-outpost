import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { emitVoice, installFakeVoice, voiceCalls, voiceRouting } from './fake-voice.ts';
import { askBox } from './home-kit.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';
import { openDestination, clickSettings } from './command-menu.ts';

async function userMessages(): Promise<number> {
  const db = openTestDb();
  try {
    const result = await db.query(`SELECT count(*)::int AS n FROM messages WHERE role = 'user'`);
    return result.rows[0].n as number;
  } finally {
    await db.end();
  }
}

async function calls(page: Page, op: string) {
  const all = [...(await voiceCalls(page)), ...(await voiceRouting(page))];
  return all.filter((call) => call.op === op);
}

async function openChat(page: Page, title: string) {
  await openChats(page);
  await page.getByRole('navigation', { name: 'Camps' }).getByText(title).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
}

test('a shortcut press in a chat dictates into its message box and sends nothing', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Write the release notes' }]);
  await installFakeVoice(page);
  await openChat(page, 'Write the release notes');
  const before = await userMessages();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Check this branch.');
  await expect.poll(async () => (await calls(page, 'setPressTarget')).at(-1)?.args).toEqual([true]);

  await emitVoice(page, { kind: 'press' });
  await expect(page.getByRole('button', { name: 'Stop dictating' })).toBeVisible();
  expect((await calls(page, 'listen')).map((call) => call.args[0])).toEqual(['dictation']);
  expect(await calls(page, 'pressIsland')).toEqual([]);

  await emitVoice(page, { kind: 'partial', id: 'listen-1', text: 'then update' });
  await expect(input).toHaveValue('Check this branch. then update');
  await emitVoice(page, {
    kind: 'final',
    id: 'listen-1',
    text: 'Then update the docs.',
    reason: 'stopped',
  });
  await expect(input).toHaveValue('Check this branch. Then update the docs.');
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeVisible();
  expect(await userMessages()).toBe(before);
});

test('a second press while dictating stops it through the same button', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Write the release notes' }]);
  await installFakeVoice(page);
  await openChat(page, 'Write the release notes');
  await emitVoice(page, { kind: 'press' });
  await expect(page.getByRole('button', { name: 'Stop dictating' })).toBeVisible();
  await emitVoice(page, { kind: 'press' });
  await expect
    .poll(async () => (await calls(page, 'stop')).map((call) => call.args[0]))
    .toEqual(['listen-1']);
});

test('a press on Home dictates into its message box', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page);
  await page.goto('/');
  await openDestination(page, 'Home');
  const input = askBox(page);
  await expect(input).toBeVisible();
  await emitVoice(page, { kind: 'press' });
  await expect
    .poll(async () => (await calls(page, 'listen')).map((call) => call.args[0]))
    .toEqual(['dictation']);
  await emitVoice(page, {
    kind: 'final',
    id: 'listen-1',
    text: 'Fix the login page.',
    reason: 'stopped',
  });
  await expect(input).toHaveValue('Fix the login page.');
});

test('a press on a screen with no message box goes to the island', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Write the release notes' }]);
  await installFakeVoice(page);
  await openChat(page, 'Write the release notes');
  await clickSettings(page);
  await expect(page.locator('[aria-modal="true"]')).toBeVisible();

  await emitVoice(page, { kind: 'press' });
  await expect.poll(async () => (await calls(page, 'pressIsland')).length).toBe(1);
  expect(await calls(page, 'listen')).toEqual([]);
});

test('with Voice off a chat is not a target for the shortcut', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Write the release notes' }]);
  await installFakeVoice(page, { enabled: false });
  await openChat(page, 'Write the release notes');
  await emitVoice(page, { kind: 'press' });
  await page.waitForTimeout(300);
  expect(await calls(page, 'listen')).toEqual([]);
  expect(await calls(page, 'setPressTarget')).toEqual([]);
  await expect(page.getByRole('button', { name: 'Stop dictating' })).toHaveCount(0);
});

test('Paper previews local corrections and returns dictation to the draft without sending', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Write the release notes' }]);
  await installFakeVoice(page);
  await openChat(page, 'Write the release notes');
  const before = await userMessages();
  await page.getByRole('button', { name: 'Add files and context' }).click();
  await page.getByRole('menuitem', { name: 'Spark Paper' }).click();
  const paper = page.getByRole('dialog', { name: 'Spark Paper' });
  const area = paper.getByRole('textbox');
  await expect(area).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await area.press('Enter');
  await expect(area).toHaveValue('\n');
  await area.fill('');
  await emitVoice(page, { kind: 'press' });
  await expect(paper.getByRole('button', { name: 'Stop dictating' })).toBeVisible();
  const text =
    'Um, check git hub PR 45 before the release.\n\nMake sure the meeting transcript keeps both speakers in order.\nThen share the release notes with the team.';
  await emitVoice(page, { kind: 'partial', id: 'listen-1', text });
  await expect(area).toHaveValue(text);
  await emitVoice(page, { kind: 'final', id: 'listen-1', text, reason: 'stopped' });
  const clean = text.replace('Um, check git hub PR 45', 'check GitHub PR #45');
  await paper.getByText('Clean up').click();
  await expect(area).toHaveValue(clean);
  await area.press('Escape');
  await expect(area).toHaveValue(text);
  await paper.getByText('Clean up').click();
  await paper.getByText('Use edits').click();
  await paper.getByText('Back to chat').click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(clean);
  expect(await userMessages()).toBe(before);
});
