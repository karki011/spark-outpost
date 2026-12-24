import { clickSettings } from './command-menu.ts';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

interface Thresholds {
  warn: number;
  compact: number;
  auto: boolean;
}

const DEFAULTS: Thresholds = { warn: 60, compact: 80, auto: true };
const ASKS_FIRST: Thresholds = { ...DEFAULTS, auto: false };

async function startAt(thresholds = DEFAULTS) {
  await resetTestDatabase({ onboarded: true });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE profiles SET compact_warn_percent = $1, compact_at_percent = $2, auto_compact = $3`,
      [thresholds.warn, thresholds.compact, thresholds.auto],
    );
  } finally {
    await db.end();
  }
}

async function newChat(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  return page.getByRole('textbox', { name: 'Message' });
}

async function sendAndWait(page: Page, text: string, turns: number) {
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(text);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await input.press('Enter');
  await expect(page.locator('.mood', { hasText: 'done' })).toHaveCount(turns, { timeout: 20_000 });
}

test('the ring warns at 60%, the card compacts at 80%, and the divider shows the summary', async ({
  page,
}) => {
  await startAt(ASKS_FIRST);
  await newChat(page);
  await sendAndWait(page, 'Plan the rollout #ctx75', 1);
  const ring = page.getByRole('button', { name: /Context window: 75% used/ });
  await expect(ring).toHaveAttribute('data-level', 'warm');
  await ring.click();
  await expect(page.getByRole('dialog', { name: 'Context window' })).toContainText(
    'Getting full. Spark asks about compacting at 80%',
  );
  await expect(page.locator('.ctx-note')).toContainText('even with a warm cache');
  await page.keyboard.press('Escape');

  await sendAndWait(page, 'Go deeper #ctx90', 2);
  await expect(page.getByRole('button', { name: /Context window: 90% used/ })).toHaveAttribute(
    'data-level',
    'hot',
  );

  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('What is next?');
  await input.press('Enter');
  const card = page.getByRole('group', { name: /This chat is almost full/ });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText("The agent's context is 90% full (180K of 200K tokens).");
  await expect(card.getByRole('button')).toHaveText([
    'Compact now',
    'Start a fresh chat with a summary',
    /^Keep going \(\d+s\)$/,
  ]);
  await card.getByRole('button', { name: 'Compact now' }).click();
  await expect(page.locator('.mood', { hasText: 'done' })).toHaveCount(3, { timeout: 20_000 });

  const divider = page.getByRole('group', { name: 'Compacted' });
  await expect(divider).toContainText('180K → 12K tokens');
  const view = divider.getByRole('button', { name: 'View summary' });
  await view.click();
  await expect(divider.getByRole('button', { name: 'Hide summary' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(divider).toContainText('Compacted the conversation');
  await expect(page.getByRole('button', { name: /^Context window/ })).toHaveCount(0);
});

test('without /compact Spark writes the summary itself', async ({ page }) => {
  await startAt();
  await newChat(page);
  await sendAndWait(page, 'Plan the rollout #ctx92 #nocompact', 1);
  await sendAndWait(page, 'What is next?', 2);

  const divider = page.getByRole('group', { name: 'Compacted with a Spark summary' });
  await expect(divider).toContainText('184K →');
  await divider.getByRole('button', { name: 'View summary' }).click();
  await expect(divider.getByRole('heading', { name: 'Compacted chat summary' })).toBeVisible();
  await expect(divider).toContainText('Plan the rollout #ctx92 #nocompact');
});

test('a fresh chat with a summary links both ways', async ({ page }) => {
  await startAt(ASKS_FIRST);
  await newChat(page);
  await sendAndWait(page, 'Ledger fixes #ctx88', 1);
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Carry on');
  await input.press('Enter');
  const card = page.getByRole('group', { name: /This chat is almost full/ });
  await card.getByRole('button', { name: 'Start a fresh chat with a summary' }).click();

  const continued = page.getByRole('group', { name: 'Continued in a fresh chat' });
  await expect(continued).toContainText('Ledger fixes #ctx88 (continued)', { timeout: 20_000 });
  await continued.getByRole('button', { name: 'Open the fresh chat' }).click();

  const seed = page.getByRole('group', { name: /Started from a summary of Ledger fixes/ });
  await expect(seed).toBeVisible();
  await expect(seed.getByRole('button', { name: 'View summary' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.locator('.msg.me', { hasText: 'Carry on' })).toBeVisible();
  await seed.getByRole('button', { name: 'Open the earlier chat' }).click();
  await expect(page.getByRole('group', { name: 'Continued in a fresh chat' })).toBeVisible();
});

test('saved thresholds drive the ring, and with automatic compaction off Spark only asks', async ({
  page,
}) => {
  await startAt({ warn: 30, compact: 50, auto: false });
  await newChat(page);
  await sendAndWait(page, 'Sketch it #ctx40', 1);
  const ring = page.getByRole('button', { name: /Context window: 40% used/ });
  await expect(ring).toHaveAttribute('data-level', 'warm');
  await ring.click();
  await expect(page.getByRole('dialog', { name: 'Context window' })).toContainText(
    'Getting full. Spark asks about compacting at 50%',
  );
  await page.keyboard.press('Escape');

  await sendAndWait(page, 'More #ctx55', 2);
  await expect(page.getByRole('button', { name: /Context window: 55% used/ })).toHaveAttribute(
    'data-level',
    'hot',
  );
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('And then?');
  await input.press('Enter');
  const card = page.getByRole('group', { name: /This chat is almost full/ });
  await expect(card).toContainText('Automatic compaction is off, so Spark asks first.', {
    timeout: 20_000,
  });
  await card.getByRole('button', { name: /^Keep going/ }).click();
  await expect(page.getByText('Kept going; Spark asks again at 60%.')).toBeVisible();
  await expect(page.locator('.mood', { hasText: 'done' })).toHaveCount(3, { timeout: 20_000 });
  await expect(page.getByRole('group', { name: /^Compacted/ })).toHaveCount(0);
});

test('a 1M window drives the ring and the compaction card', async ({ page }) => {
  await startAt(ASKS_FIRST);
  await newChat(page);
  await sendAndWait(page, 'Read the whole repo #window1m #ctx65', 1);
  const ring = page.getByRole('button', {
    name: 'Context window: 65% used, 650K of 1M tokens',
  });
  await expect(ring).toHaveAttribute('data-level', 'warm');

  await sendAndWait(page, 'Keep reading #ctx85', 2);
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('What is next?');
  await input.press('Enter');
  const card = page.getByRole('group', { name: /This chat is almost full/ });
  await expect(card).toContainText("The agent's context is 85% full (850K of 1M tokens).", {
    timeout: 20_000,
  });
});

test('a costly completed plan offers a linked fresh chat without sending a message', async ({
  page,
}) => {
  await startAt();
  await newChat(page);
  await sendAndWait(page, 'Review parser CP-73455', 1);
  const db = openTestDb();
  try {
    await db.query(`UPDATE runs SET cost_usd=120, todo=$1 WHERE parent_run_id IS NULL`, [
      JSON.stringify([{ content: 'Review parser', priority: 'high', status: 'completed' }]),
    ]);
  } finally {
    await db.end();
  }
  await page.reload();
  const line = page.locator('.cost-handoff');
  await expect(line).toContainText('the plan is complete');
  await expect(line).toContainText('$120.00');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeEditable();
  await line.getByRole('button', { name: 'Start a new chat with a handoff' }).click();
  const summary = page.getByRole('group', { name: /Started from a summary/ });
  await expect(summary).toContainText('CP-73455');
  await expect(page.locator('.mood')).toHaveCount(0);
  await summary.getByRole('button', { name: 'Open the earlier chat' }).click();
  await expect(page.getByRole('group', { name: 'Continued in a fresh chat' })).toBeVisible();
  await expect(line).toHaveCount(0);
});

test('fresh chat suggestions accept a custom cost or switch off', async ({ page }) => {
  await startAt();
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Chats & autonomy' })
    .click();
  const spark = page.getByRole('dialog', { name: 'Chats & autonomy' });
  await spark.locator('summary').filter({ hasText: 'Context compaction' }).click();
  const saved = () =>
    page.waitForResponse((response) => response.url().endsWith('/api/profile') && response.ok());
  const profile = async () => (await (await page.request.get('/api/setup')).json()).profile;
  const threshold = spark.getByRole('textbox', { name: 'Fresh chat threshold in US dollars' });
  await expect(threshold).toHaveValue('100');
  await threshold.fill('0');
  await expect(threshold).toHaveAttribute('aria-invalid', 'true');
  await threshold.fill('85.25');
  await Promise.all([saved(), threshold.press('Enter')]);
  expect((await profile()).handoffUsd).toBe(85.25);
  const suggest = spark.getByRole('switch', { name: 'Suggest a fresh chat at' });
  await Promise.all([saved(), suggest.click()]);
  expect((await profile()).handoffUsd).toBeNull();
  await expect(threshold).toHaveCount(0);
});
