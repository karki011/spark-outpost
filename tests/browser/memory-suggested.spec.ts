import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openDestination } from './command-menu.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

interface Seeded {
  section: 'setup' | 'never' | 'know' | null;
  text: string;
  readOutside?: boolean;
}

const SAVED: [string, string][] = [
  ['setup', 'Use pnpm, never npm'],
  ['setup', 'Start `pnpm mock:pay` before the checkout tests'],
  ['never', 'edit anything in `legacy/`'],
  ['know', 'Prices are stored in cents, in `src/money.ts`'],
];

const SUGGESTED: Seeded[] = [
  { section: 'setup', text: 'Add `--run` to `pnpm test`, or it keeps watching' },
  { section: 'know', text: 'Deploys go out from the `release` branch', readOutside: true },
  { section: null, text: 'Prefers pnpm over yarn' },
];

async function seed(names: readonly string[], suggested: readonly Seeded[]): Promise<void> {
  const db = openTestDb();
  const chat = randomUUID();
  try {
    await db.query(
      `INSERT INTO conversations (id, workspace_id, title, seen_at)
       SELECT $1, id, 'Upgrade the payments client', now() FROM workspaces LIMIT 1`,
      [chat],
    );
    const ids = names.map(() => randomUUID());
    for (const [index, name] of names.entries()) {
      await db.query(
        'INSERT INTO projects (id, workspace_id, name, root_path) SELECT $1, id, $2, $3 FROM workspaces LIMIT 1',
        [ids[index], name, `/tmp/memory-suggested/${name}`],
      );
    }
    for (const [position, [section, body]] of SAVED.entries()) {
      await db.query(
        `INSERT INTO camp_memory_lines
           (id, workspace_id, project_id, section, body, body_key, source, position)
         SELECT $1, id, $2, $3, $4, lower($4), 'user', $5 FROM workspaces LIMIT 1`,
        [randomUUID(), ids[0], section, body, position],
      );
    }
    for (const [index, line] of suggested.entries()) {
      await db.query(
        `INSERT INTO memory_suggestions (id, workspace_id, target_kind, origin, project_id, section,
           conversation_id, read_outside, body, body_key, created_at)
         SELECT $1, id, $2, 'agent', $3, $4, $5, $6, $7, lower($7),
           now() - make_interval(mins => $8)
         FROM workspaces LIMIT 1`,
        [
          randomUUID(),
          line.section ? 'camp' : 'about_me',
          line.section ? ids[0] : null,
          line.section,
          chat,
          line.readOutside ?? false,
          line.text,
          suggested.length - index,
        ],
      );
    }
  } finally {
    await db.end();
  }
}

async function shoot(page: Page, name: string): Promise<void> {
  const folder = process.env.SPARK_MEMORY_SHOTS;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.screenshot({
      path: path.join(folder, `${name}-${scheme}.png`),
      animations: 'disabled',
    });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
}

const suggested = (page: Page, name: RegExp) =>
  page.locator('.ms-sentence').filter({ hasText: name });
const note = (page: Page) => page.getByRole('complementary', { name: 'About this suggestion' });

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('a suggested sentence waits in the camp’s briefing until it is kept or dismissed', async ({
  page,
}) => {
  await seed(['storefront', 'atlas'], SUGGESTED);
  await openChats(page);
  await openDestination(page, 'Memory');
  await expect(page.getByText('Agents suggested sentences in 1 camp.')).toBeVisible();
  await expect(page.locator('.cbs-card').first()).toContainText('2 suggestions waiting');
  await shoot(page, 'memory-page');

  await page.getByRole('button', { name: 'storefront, 4 lines, 2 suggestions waiting' }).click();
  await expect(page.getByText('2 suggested sentences are waiting.')).toBeVisible();
  const run = suggested(page, /keeps watching/);
  await expect(page.locator('.cb-part').first()).toContainText('Add --run to pnpm test');
  await expect(run).toContainText('Suggested');
  await run.focus();
  await page.keyboard.press('Enter');
  await expect(note(page)).toContainText('An agent suggested this');
  await expect(note(page)).toContainText('Agents are not told this until you keep it.');
  const axe = await new AxeBuilder({ page }).include('.cb').analyze();
  expect(axe.violations).toEqual([]);
  await shoot(page, 'briefing');

  await note(page)
    .getByRole('button', { name: /^Keep:/ })
    .click();
  await expect(page.locator('.ms-sentence')).toHaveCount(1);
  const kept = page.locator('.cb-sentence').filter({ hasText: /keeps watching/ });
  await expect(kept).toBeFocused();
  await expect(kept).not.toContainText('Suggested');
  await expect(page.getByText('5 of 20 lines')).toBeVisible();
  await expect(page.getByText('Remembered for storefront')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo remembering for storefront' })).toBeVisible();
  await shoot(page, 'kept-receipt');
  await kept.press('Enter');
  await expect(page.getByRole('complementary', { name: 'About this sentence' })).toContainText(
    'An agent suggested this and you kept it',
  );

  const deploys = suggested(page, /release/);
  await deploys.click();
  await expect(note(page)).toContainText('Check it first.');
  await expect(note(page)).toContainText(
    'such as a web page, a ticket, another chat or another app',
  );
  await shoot(page, 'read-outside');
  await note(page)
    .getByRole('button', { name: /^Dismiss:/ })
    .click();
  await expect(page.locator('.ms-sentence')).toHaveCount(0);
  await expect(page.getByText('suggested sentences are waiting')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Add to this briefing' })).toBeFocused();

  await page.getByRole('button', { name: 'Memory', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'storefront, 5 lines' })).toBeVisible();
  await expect(page.getByText('Agents suggested sentences')).toHaveCount(0);
});

test('a sentence suggested about you is kept into About me from under its box', async ({
  page,
}) => {
  await seed(['storefront'], SUGGESTED);
  await openChats(page);
  await openDestination(page, 'Memory');
  const line = suggested(page, /Prefers pnpm/);
  await expect(line).toBeVisible();
  await line.click();
  await expect(note(page)).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('.about-me').analyze();
  expect(axe.violations).toEqual([]);
  await shoot(page, 'about-me');
  await note(page)
    .getByRole('button', { name: /^Keep:/ })
    .click();
  await expect(page.locator('.about-me .ms-sentence')).toHaveCount(0);
  const box = page.getByRole('textbox', { name: 'About me' });
  await expect(box).toHaveValue('Prefers pnpm over yarn');
  await expect(page.getByText('Remembered about you')).toBeVisible();
  await page.getByRole('button', { name: 'Undo remembering about you' }).click();
  await expect(page.getByText('Not remembered')).toBeVisible();
  await expect(box).toHaveValue('');
  await expect(page.locator('.about-me .ms-sentence')).toHaveCount(0);
});

test('typing the suggested words into About me yourself retires the suggestion', async ({
  page,
}) => {
  await seed(['storefront'], SUGGESTED);
  await openChats(page);
  await openDestination(page, 'Memory');
  await expect(suggested(page, /Prefers pnpm/)).toBeVisible();
  await page.getByRole('textbox', { name: 'About me' }).fill('Prefers pnpm over yarn');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.about-me .ms-sentence')).toHaveCount(0);
});

test('Dismiss moves to the next sentence as shown, and Undo takes a kept one back out', async ({
  page,
}) => {
  await seed(
    ['storefront'],
    [
      { section: 'know', text: 'Deploys go out from the `release` branch' },
      { section: 'setup', text: 'Add `--run` to `pnpm test`, or it keeps watching' },
      { section: 'know', text: 'Emails are sent by the worker' },
    ],
  );
  await openChats(page);
  await openDestination(page, 'Memory');
  await page.getByRole('button', { name: 'storefront, 4 lines, 3 suggestions waiting' }).click();
  await suggested(page, /release/).click();
  await note(page)
    .getByRole('button', { name: /^Dismiss:/ })
    .click();
  const emails = suggested(page, /Emails/);
  await expect(emails).toBeFocused();

  await page.keyboard.press('Enter');
  await note(page)
    .getByRole('button', { name: /^Keep:/ })
    .click();
  await expect(page.locator('.cb-sentence').filter({ hasText: /Emails/ })).toBeFocused();
  await page.getByRole('button', { name: 'Undo remembering for storefront' }).click();
  await expect(page.getByText('Not remembered')).toBeVisible();
  await expect(page.locator('.cb-sentence').filter({ hasText: /Emails/ })).toHaveCount(0);
  await expect(page.locator('.ms-sentence')).toHaveCount(1);
});

test('a suggestion that has already left says so and hands focus to the next one', async ({
  page,
}) => {
  await seed(
    ['storefront'],
    [
      { section: 'know', text: 'Deploys go out from the `release` branch' },
      { section: 'know', text: 'Emails are sent by the worker' },
    ],
  );
  await openChats(page);
  await openDestination(page, 'Memory');
  await page.getByRole('button', { name: 'storefront, 4 lines, 2 suggestions waiting' }).click();
  await suggested(page, /release/).click();
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = now()
       WHERE origin = 'agent' AND body LIKE 'Deploys%'`,
    );
  } finally {
    await db.end();
  }
  await note(page)
    .getByRole('button', { name: /^Keep:/ })
    .click();
  await expect(page.locator('.ms-sentence')).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveText('That suggestion is no longer waiting.');
  await expect(suggested(page, /Emails/)).toBeFocused();
  await expect(page.locator('.cb-sentence').filter({ hasText: /release/ })).toHaveCount(0);
});

test('camps with suggestions come first among fifty', async ({ page }) => {
  const names = Array.from({ length: 50 }, (_, index) => `project-${index + 1}`);
  await seed(names, SUGGESTED.slice(0, 1));
  await openChats(page);
  await openDestination(page, 'Memory');
  await expect(page.locator('.cbs-card')).toHaveCount(4);
  await expect(page.locator('.cbs-card').first()).toContainText('project-1');
  await expect(page.locator('.cbs-card').first()).toContainText('1 suggestion waiting');
});
