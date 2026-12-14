import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addSpark, openSparkEditor } from './crew-files-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats, openFromMore } from './navigation.ts';
import { animationsSettled } from './settle.ts';

const SHOTS = process.env.SPARK_MEMORY_SHOTS ?? '';

test.use({ deviceScaleFactor: 2 });

const LINES = [
  'We ship on Thursdays',
  'Lead a review with the highest severity finding',
  'Name the file and line for every finding',
];

async function shoot(page: Page, target: Locator | Page, name: string) {
  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await animationsSettled(page);
    await target.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
}

async function addLine(page: Page, sparkId: string, text: string) {
  const added = await page.request.post(`/api/teammates/${sparkId}/memory`, {
    data: { operationId: crypto.randomUUID(), text },
  });
  expect(added.ok()).toBe(true);
}

async function openMemory(page: Page) {
  await page.goto('/');
  await openFromMore(page, 'Sparks');
  await page
    .locator('main.sparks')
    .getByRole('button', { name: /^Open Juniper\./ })
    .click();
  await openSparkEditor(page, 'Juniper', 'Memory');
  const memory = page.getByRole('region', { name: 'What Juniper remembers' });
  await expect(memory).toContainText('of 20 lines');
  return memory;
}

async function holdSecretLine(sparkId: string) {
  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO teammate_memory_lines
         (id, workspace_id, teammate_id, body, body_key, source, position)
       SELECT gen_random_uuid(), workspace_id, id, $2, lower($2), 'user', 99
       FROM teammates WHERE id = $1`,
      [sparkId, 'The staging token is ghp_0123456789abcdefghijklmnopqrstuvwxyzAB'],
    );
  } finally {
    await db.end();
  }
}

test('Spark memory screenshots', async ({ page }) => {
  test.skip(!SHOTS, 'Set SPARK_MEMORY_SHOTS to a folder to write the screenshots.');
  test.setTimeout(180_000);
  await resetTestDatabase({ onboarded: true, catalog: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });

  await openMemory(page);
  await shoot(page, page, 'memory-empty');
  await page.getByRole('button', { name: 'Back to Juniper' }).click();
  await page.getByRole('button', { name: 'More for Juniper' }).click();
  await shoot(page, page, 'memory-in-menu');
  await page.keyboard.press('Escape');

  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Review the release checklist');
  await input.press('Enter');
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible({ timeout: 20_000 });
  await input.fill('Juniper, remember we ship on Thursdays');
  await shoot(page, page.locator('.composer'), 'composer-destination');
  await input.press('Enter');
  await expect(page.locator('.thread .memory-note')).toContainText('Remembered for Juniper');
  await shoot(page, page, 'chat-line');
  await input.fill('Junipr, remember tabs');
  await input.press('Enter');
  await expect(page.locator('.composer .memory-note')).toContainText('No Spark has that name');
  await shoot(page, page.locator('.composer'), 'composer-unknown-name');
  await input.fill('');

  for (const text of LINES.slice(1)) await addLine(page, juniper, text);
  const withLines = await openMemory(page);
  await expect(withLines.getByRole('listitem')).toHaveCount(3);
  await shoot(page, page, 'memory-lines');
  await withLines.getByRole('button', { name: `Edit: ${LINES[1]}` }).click();
  await shoot(page, page, 'memory-editing');

  await holdSecretLine(juniper);
  const held = await openMemory(page);
  await expect(held).toContainText('Looks like a secret');
  await shoot(page, page, 'memory-held-line');

  for (let index = 0; index < 16; index += 1) {
    await addLine(page, juniper, `Checklist item ${index + 1} stays in the release notes`);
  }
  const full = await openMemory(page);
  await expect(full).toContainText('Full');
  await shoot(page, page, 'memory-full');
  await page
    .locator('main.sparks .spk-body')
    .evaluate((body) => body.scrollTo(0, body.scrollHeight));
  await shoot(page, page, 'memory-full-end');
});
