import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';
import { animationsSettled } from './settle.ts';

const SHOTS = process.env.SPARK_MEMORY_SHOTS ?? '';
const SWITCH = 'Learn formatting preferences automatically';
const SHORT_ASKS = [
  'Always keep answers short',
  'Always keep answers short please',
  'Always keep your answers short',
];
const BULLET_ASKS = [
  'Always use bullet points',
  'Always use bullet points please',
  'Always use bullet points in lists',
];
const SHORT_LINE = 'Keep replies short.';
const BULLET_LINE = 'Use bullet points for lists.';
const EDITED = 'Use bullets for anything with three or more items';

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

async function inDb<T>(read: (db: ReturnType<typeof openTestDb>) => Promise<T>): Promise<T> {
  const db = openTestDb();
  try {
    return await read(db);
  } finally {
    await db.end();
  }
}

const recordSparkAndSpreadDays = (sparkId: string, earlier: readonly string[]) =>
  inDb(async (db) => {
    await db.query(`UPDATE runs SET acting_teammate_id = $1 WHERE parent_run_id IS NULL`, [
      sparkId,
    ]);
    await db.query(
      `UPDATE profiles SET memory_suggestions_since = memory_suggestions_since - interval '3 days'`,
    );
    await db.query(
      `UPDATE messages SET created_at = created_at - interval '30 hours'
       WHERE role = 'user' AND content = ANY($1::text[])`,
      [earlier],
    );
  });

const savedLines = () =>
  inDb(async (db) => {
    const { rows } = await db.query<{ text: string }>(
      `SELECT text FROM about_me_lines UNION ALL SELECT body FROM teammate_memory_lines
       ORDER BY 1`,
    );
    return rows.map((row) => row.text);
  });

async function openMemory(page: Page) {
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const memory = page.getByRole('dialog', { name: 'Memory' });
  const learning = memory.getByRole('region', { name: 'Automatic learning', exact: true });
  await expect(learning).toBeVisible();
  return { memory, learning };
}

const card = (within: Locator, text: string) => within.locator('.mh-candidate', { hasText: text });

test('formatting asked for three times is learned, shown as learned, and undone or kept', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await openChats(page);
  const juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });

  const first = await openMemory(page);
  const learn = first.learning.getByRole('switch', { name: SWITCH });
  await expect(learn).toBeDisabled();
  await expect(learn).toHaveAttribute('aria-checked', 'false');
  await expect(
    first.learning.getByText(/Turn on Suggest things to remember to use this\./),
  ).toBeVisible();
  await shoot(page, first.learning, 'learning-off');
  await first.memory.getByRole('switch', { name: 'Learn from past chats' }).click();
  await first.memory.getByRole('switch', { name: 'Suggest things to remember' }).click();
  await expect(learn).toBeEnabled();
  await learn.focus();
  await page.keyboard.press('Space');
  const notice = first.learning.getByRole('group', { name: 'Before you turn this on' });
  await expect(notice).toContainText('Automatic learning sends nothing more.');
  await expect(notice).toContainText('never approves or allows anything');
  await expect(learn).toHaveAttribute('aria-checked', 'false');
  await expect(notice.getByRole('button', { name: 'Turn on' })).toBeFocused();
  await shoot(page, first.learning, 'learning-notice');
  await page.keyboard.press('Enter');
  await expect(learn).toHaveAttribute('aria-checked', 'true');
  await expect(first.learning.getByText('Nothing learned yet.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Memory' })).toHaveCount(0);

  for (const text of [...SHORT_ASKS, ...BULLET_ASKS]) await sayInNewChat(page, text);
  await sayInNewChat(page, 'Fix the flaky login test');
  await recordSparkAndSpreadDays(juniper, [SHORT_ASKS[0]!, BULLET_ASKS[0]!]);

  const { memory, learning } = await openMemory(page);
  await memory.getByRole('button', { name: 'Review now' }).click();
  const list = learning.getByRole('region', { name: 'Learned lines (2)' });
  await expect(list).toBeVisible({ timeout: 90_000 });
  await expect(learning.getByText('0 saved lines · 2 learned · 0 paused')).toBeVisible();
  const short = card(list, SHORT_LINE);
  await expect(short.locator('.mh-chip')).toHaveText('Juniper');
  await expect(short.locator('.ml-badge')).toHaveText('Learned');
  await expect(short.getByRole('list', { name: 'What you typed' })).toContainText(SHORT_ASKS[0]!);
  await expect(list).not.toContainText('flaky login');
  await expect(memory.getByRole('heading', { name: 'Suggestions (0)' })).toBeVisible();
  expect(await savedLines()).toEqual([]);
  await shoot(page, learning, 'learning-learned');
  await shoot(page, memory, 'learning-memory');

  await short.getByRole('button', { name: `Undo learning: ${SHORT_LINE}` }).focus();
  await page.keyboard.press('Enter');
  await expect(learning.getByRole('heading', { name: 'Learned lines (1)' })).toBeFocused();
  await expect(learning.locator('.mh-candidate-text')).toHaveText([BULLET_LINE]);

  await page.keyboard.press('Escape');
  await openSparksPage(page);
  await page
    .locator('main.sparks')
    .getByRole('button', { name: /^Open Juniper\./ })
    .click();
  await openSparkEditor(page, 'Juniper', 'Memory');
  const editor = page.getByRole('region', { name: 'What Juniper remembers' });
  const learned = editor.getByRole('region', { name: 'Learned automatically' });
  await expect(card(learned, BULLET_LINE).locator('.ml-badge')).toHaveText('Learned');
  await shoot(page, editor, 'learning-spark');
  await card(learned, BULLET_LINE)
    .getByRole('button', { name: `Edit: ${BULLET_LINE}` })
    .click();
  const line = learned.getByRole('textbox', { name: 'Line to save for Juniper' });
  await expect(line).toBeFocused();
  await expect(learned.getByText('Saving makes this your own line.')).toBeVisible();
  await shoot(page, editor, 'learning-spark-editing');
  await line.fill(EDITED);
  await page.keyboard.press('Enter');
  await expect(editor.getByRole('region', { name: 'Learned automatically' })).toHaveCount(0);
  await expect(editor.locator('.spk-memory-text', { hasText: EDITED })).toBeVisible();
  expect(await savedLines()).toEqual([EDITED]);

  await page.reload();
  const again = await openMemory(page);
  await again.memory.getByRole('button', { name: 'Review now' }).click();
  await expect(again.memory.getByText(/Last looked/)).toBeVisible({ timeout: 60_000 });
  await expect(again.learning.getByRole('heading', { name: 'Learned lines (0)' })).toBeVisible();
  await again.learning.getByRole('switch', { name: SWITCH }).click();
  await expect(again.learning.getByRole('switch', { name: SWITCH })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(again.learning.getByText(/Learned lines/)).toHaveCount(0);
  await shoot(page, again.memory, 'learning-switched-off');
  expect(await savedLines()).toEqual([EDITED]);
});

test('automatic learning starts off and cannot be turned on by itself', async ({ page }) => {
  await openChats(page);
  const state = await page.request.get('/api/memory/learning');
  expect(state.status()).toBe(200);
  expect(await state.json()).toMatchObject({ enabled: false, entries: [] });
  const refused = await page.request.put('/api/memory/learning/setting', {
    data: { enabled: true, noticed: true },
  });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: 'Turn on Suggest things to remember first.' });
});
