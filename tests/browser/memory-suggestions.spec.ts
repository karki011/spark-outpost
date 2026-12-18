import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';
import { animationsSettled } from './settle.ts';

const SHOTS = process.env.SPARK_MEMORY_SHOTS ?? '';
const SEVERITY = 'Always lead a review with the highest severity finding';
const SHORT = 'Always keep answers short';
const CITE = 'Always cite the file and line';
const EDITED = 'Keep answers to three lines';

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

const linkNewestChatTo = (sparkId: string) =>
  inDb((db) =>
    db.query(
      `UPDATE conversations SET teammate_id = $1
       WHERE id = (SELECT id FROM conversations WHERE kind = 'chat'
                   ORDER BY created_at DESC LIMIT 1)`,
      [sparkId],
    ),
  );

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
  const found = memory.getByRole('region', { name: 'Suggestions', exact: true });
  await expect(found).toBeVisible();
  return { memory, found };
}

const card = (within: Locator, text: string) => within.locator('.mh-candidate', { hasText: text });

test('suggestions are offered, and only an accepted one is saved', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await openChats(page);
  const juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });

  const first = await openMemory(page);
  const suggest = first.found.getByRole('switch', { name: 'Suggest things to remember' });
  await expect(suggest).toBeDisabled();
  await expect(first.found.getByText(/Turn on Learn from past chats to use this\./)).toBeVisible();
  await shoot(page, first.memory, 'suggestions-off');
  await first.memory.getByRole('switch', { name: 'Learn from past chats' }).click();
  await expect(suggest).toBeEnabled();
  await suggest.focus();
  await page.keyboard.press('Space');
  await expect(suggest).toHaveAttribute('aria-checked', 'true');
  await expect(first.found.getByText('No suggestions right now.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Memory' })).toHaveCount(0);

  await sayInNewChat(page, SHORT);
  await sayInNewChat(page, SEVERITY);
  await linkNewestChatTo(juniper);
  await sayInNewChat(page, CITE);
  await sayInNewChat(page, 'Fix the flaky login test');

  const { memory, found } = await openMemory(page);
  await found.getByRole('button', { name: 'Review now' }).click();
  const list = found.getByRole('region', { name: 'Suggestions (3)' });
  await expect(list).toBeVisible({ timeout: 60_000 });
  await expect(found.getByText(/Last looked .* · 4 chats read today\./)).toBeVisible();
  await expect(card(list, SEVERITY).locator('.mh-chip')).toHaveText('Juniper');
  await expect(card(list, SHORT).locator('.mh-chip')).toHaveText('About me');
  await expect(card(list, SHORT).getByRole('list', { name: 'What you typed' })).toContainText(
    SHORT,
  );
  await expect(list).not.toContainText('flaky login');
  expect(await savedLines()).toEqual([]);
  await shoot(page, memory, 'suggestions-waiting');
  await shoot(page, found, 'suggestions-waiting-section');

  const accept = card(list, SEVERITY).getByRole('button', {
    name: `Accept for Juniper: ${SEVERITY}`,
  });
  await accept.focus();
  await page.keyboard.press('Enter');
  await expect(found.getByText('Remembered for Juniper')).toBeVisible();
  await expect(found.getByRole('heading', { name: 'Suggestions (2)' })).toBeFocused();
  expect(await savedLines()).toEqual([SEVERITY]);

  await card(found, SHORT)
    .getByRole('button', { name: `Edit: ${SHORT}` })
    .click();
  const line = found.getByRole('textbox', { name: 'Line to save for About me' });
  await expect(line).toBeFocused();
  await shoot(page, found, 'suggestions-editing');
  await line.fill(EDITED);
  await page.keyboard.press('Enter');
  await expect(found.getByText('Remembered about you')).toBeVisible();
  await expect(memory.getByRole('textbox', { name: 'About me' })).toHaveValue(new RegExp(EDITED));
  expect(await savedLines()).toEqual([SEVERITY, EDITED].sort());

  await card(found, CITE)
    .getByRole('button', { name: `Dismiss: ${CITE}` })
    .click();
  await expect(found.getByText('1 suggestion set aside and not offered again.')).toBeVisible();
  await expect(found.getByText('No suggestions right now.')).toBeVisible();
  await shoot(page, found, 'suggestions-decided');

  await found.getByRole('button', { name: 'Undo remembering for Juniper' }).click();
  await expect(found.getByText('Not remembered')).toBeVisible();
  expect(await savedLines()).toEqual([EDITED]);

  await page.reload();
  const again = await openMemory(page);
  await again.found.getByRole('button', { name: 'Review now' }).click();
  await expect(again.found.getByText(/Last looked/)).toBeVisible({ timeout: 60_000 });
  await expect(again.found.getByRole('heading', { name: 'Suggestions (0)' })).toBeVisible();
  expect(await savedLines()).toEqual([EDITED]);
});

test('a Spark’s Memory says how many suggestions wait for it', async ({ page }) => {
  test.setTimeout(120_000);
  await openChats(page);
  const juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });
  for (const part of ['history', 'suggestions']) {
    const turned = await page.request.put(`/api/memory/${part}/setting`, {
      data: { enabled: true },
    });
    expect(turned.status()).toBe(200);
  }
  await sayInNewChat(page, SEVERITY);
  await linkNewestChatTo(juniper);
  expect((await page.request.post('/api/memory/suggestions/review', { data: {} })).status()).toBe(
    200,
  );
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get('/api/memory/suggestions')).json()) as {
            suggestions: unknown[];
          }
        ).suggestions.length,
      { timeout: 60_000 },
    )
    .toBe(1);

  await openSparksPage(page);
  await page
    .locator('main.sparks')
    .getByRole('button', { name: /^Open Juniper\./ })
    .click();
  await openSparkEditor(page, 'Juniper', 'Memory');
  const editor = page.getByRole('region', { name: 'What Juniper remembers' });
  await expect(editor.getByText('1 suggestion waiting for Juniper.')).toBeVisible();
  await shoot(page, editor, 'suggestions-spark-count');
  await editor.getByRole('button', { name: 'Review in Settings' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Memory' }).getByRole('region', { name: 'Suggestions (1)' }),
  ).toBeVisible();
});
