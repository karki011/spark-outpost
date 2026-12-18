import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addSpark } from './crew-files-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';
import { animationsSettled } from './settle.ts';

const SHOTS = process.env.SPARK_MEMORY_SHOTS ?? '';
const SEVERITY = 'Always lead a review with the highest severity finding';
const SHORT = 'Always keep answers short';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

async function shoot(page: Page, target: Locator, name: string) {
  if (!SHOTS) return;
  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await animationsSettled(page);
    await target.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
}

async function sayInNewChat(page: Page, text: string) {
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(text);
  await input.press('Enter');
  await expect(page.locator('.md', { hasText: `You wrote: "${text}"` })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible({ timeout: 20_000 });
}

async function linkNewestChatTo(sparkId: string) {
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE conversations SET teammate_id = $1
       WHERE id = (SELECT id FROM conversations WHERE kind = 'chat'
                   ORDER BY created_at DESC LIMIT 1)`,
      [sparkId],
    );
  } finally {
    await db.end();
  }
}

async function savedAnywhere(): Promise<number> {
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ lines: number }>(
      `SELECT (SELECT count(*) FROM about_me_lines)::int
            + (SELECT count(*) FROM teammate_memory_lines)::int AS lines`,
    );
    return rows[0]!.lines;
  } finally {
    await db.end();
  }
}

async function openMemory(page: Page) {
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const memory = page.getByRole('dialog', { name: 'Memory' });
  const past = memory.getByRole('region', { name: 'Past chats' });
  await expect(past).toBeVisible();
  return { memory, past };
}

test('a preview of past chats shows what Spark could learn and saves nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openChats(page);
  const juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });
  await sayInNewChat(page, SHORT);
  await sayInNewChat(page, SEVERITY);
  await linkNewestChatTo(juniper);
  await sayInNewChat(page, 'Fix the flaky login test');

  const { memory, past } = await openMemory(page);
  const toggle = past.getByRole('switch', { name: 'Learn from past chats' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(past.getByRole('button', { name: 'Start preview' })).toHaveCount(0);
  await shoot(page, memory, 'history-off');

  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(past.getByText(/^3 chats with 3 messages you typed/)).toBeVisible();
  await expect(past.getByText('Already read: 0. To read: 3.')).toBeVisible();
  const where = past.getByRole('list', { name: 'Where a preference would go' });
  await expect(where.getByRole('listitem').filter({ hasText: 'Juniper' })).toContainText('1 chat');
  await expect(where.getByRole('listitem').filter({ hasText: 'About me' })).toContainText(
    '2 chats',
  );
  await expect(
    past.getByText(/tokens of excerpts in 1 request to Claude · Spark has no price for this model/),
  ).toBeVisible();
  await expect(past.getByText(/Spark sends shortened excerpts, with secrets hidden/)).toBeVisible();
  await expect(past.getByText('Deleted chats are gone and are never read.')).toBeVisible();
  await shoot(page, memory, 'history-inventory');

  const ranges = past.getByRole('radiogroup', { name: 'Chats to read' });
  await ranges.getByRole('radio', { name: 'Last 30 days' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(ranges.getByRole('radio', { name: 'All history' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await past.getByRole('checkbox', { name: 'Include archived chats' }).check();
  await expect(past.getByText(/^3 chats with 3 messages you typed/)).toBeVisible();

  const start = past.getByRole('button', { name: 'Start preview' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(past.getByText('Preview finished. 3 of 3 chats read.')).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    past.getByText('Nothing has been saved. These are examples of what Spark could suggest later.'),
  ).toBeVisible();
  const examples = past.getByRole('region', { name: 'Examples (2)' });
  const forJuniper = examples.locator('.mh-candidate', { hasText: SEVERITY });
  await expect(forJuniper.locator('.mh-chip')).toHaveText('Juniper');
  await expect(forJuniper.getByRole('list', { name: 'What you typed' })).toContainText(SEVERITY);
  const forMe = examples.locator('.mh-candidate', { hasText: SHORT });
  await expect(forMe.locator('.mh-chip')).toHaveText('About me');
  await expect(examples).not.toContainText('flaky login');
  await expect(memory.getByRole('textbox', { name: 'About me' })).toHaveValue('');
  expect(await savedAnywhere()).toBe(0);
  await shoot(page, memory, 'history-finished');
  await shoot(page, past, 'history-finished-section');

  await page.reload();
  const again = await openMemory(page);
  await expect(again.past.getByText('Preview finished. 3 of 3 chats read.')).toBeVisible();
  await again.past.getByRole('button', { name: 'Clear preview' }).click();
  await expect(again.past.getByText('Already read: 3. To read: 0.')).toBeVisible();
  await expect(
    again.past.getByText('Every chat in this range is already read. No model is needed.'),
  ).toBeVisible();
  await shoot(page, again.memory, 'history-read-before');

  await again.past.getByRole('button', { name: 'Start preview' }).click();
  await expect(again.past.getByRole('region', { name: 'Examples (2)' })).toBeVisible();
  await forMe.getByRole('button').first().click();
  await expect(page.getByRole('dialog', { name: 'Memory' })).toHaveCount(0);
  await expect(page.locator('.md', { hasText: `You wrote: "${SHORT}"` })).toBeVisible();
  expect(await savedAnywhere()).toBe(0);
});
