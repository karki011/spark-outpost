import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openModels } from './models-screen.ts';
import { asPairedPhone } from './paired-phone.ts';
import { openSettingsTab } from './command-menu.ts';

const DAY_MS = 86_400_000;
const retiresOn = new Date(Date.now() + 10 * DAY_MS).toISOString().slice(0, 10);
const shownDay = new Date(`${retiresOn}T00:00:00Z`).toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const TITLE = `2 settings use GPT-5.6 Luna, retiring ${shownDay}`;

async function seedRetiringPicks(): Promise<void> {
  await resetTestDatabase({ onboarded: true, connected: ['codex'], catalog: true });
  const db = openTestDb();
  try {
    const facts = { 'gpt-5.6-luna': { retiresOn, successor: 'gpt-6-sol' } };
    await db.query(`UPDATE provider_capabilities SET model_facts = $1 WHERE provider = 'codex'`, [
      JSON.stringify(facts),
    ]);
    await db.query(
      `UPDATE provider_connections SET model = 'gpt-5.6-luna' WHERE provider = 'codex'`,
    );
    await db.query(
      `INSERT INTO delegation_tiers (workspace_id, provider, tier, model)
       SELECT workspace_id, 'codex', 'heavy', 'gpt-5.6-luna' FROM provider_connections
       WHERE provider = 'codex'`,
    );
  } finally {
    await db.end();
  }
}

async function savedModels(): Promise<string[]> {
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ model: string }>(
      `SELECT model FROM provider_connections WHERE provider = 'codex'
       UNION ALL SELECT model FROM delegation_tiers WHERE provider = 'codex'`,
    );
    return rows.map((row) => row.model);
  } finally {
    await db.end();
  }
}

async function openHealth(page: Page) {
  await page.goto('/');
  await openSettingsTab(page, 'About');
  await page.locator('summary').filter({ hasText: 'Health' }).click();
  return page.getByRole('region', { name: 'Health', exact: true });
}

test.beforeEach(seedRetiringPicks);

test('Health lists saved picks of a retiring model and one Switch moves them all', async ({
  page,
}) => {
  const health = await openHealth(page);
  const models = health.getByRole('list', { name: 'Models' });
  const row = models.getByRole('listitem').filter({ hasText: TITLE });
  await expect(row).toContainText('Retiring');
  const scan = await new AxeBuilder({ page }).include('.health-source').analyze();
  expect(scan.violations.map((violation) => violation.id)).toEqual([]);

  const switchButton = row.getByRole('button', { name: 'Switch to 6 Sol' });
  await switchButton.focus();
  await page.keyboard.press('Enter');
  await expect(models).toHaveCount(0);
  expect(await savedModels()).toEqual(['gpt-6-sol', 'gpt-6-sol']);
});

test('the Models tab shows the same line with Switch', async ({ page }) => {
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  const line = codex.getByRole('note').filter({ hasText: TITLE });
  await expect(line).toBeVisible();
  await line.getByRole('button', { name: 'Switch to 6 Sol' }).click();
  await expect(line).toHaveCount(0);
  expect(await savedModels()).toEqual(['gpt-6-sol', 'gpt-6-sol']);
});

test('a paired device sees the line but switches nothing', async ({ page }) => {
  await asPairedPhone(page);
  const dialog = await openModels(page);
  const line = dialog
    .getByRole('region', { name: 'Codex' })
    .getByRole('note')
    .filter({ hasText: TITLE });
  await expect(line).toBeVisible();
  await expect(line.getByRole('button')).toHaveCount(0);
});
