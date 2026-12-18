import { openDestination } from './command-menu.ts';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { newChatBox } from './home-kit.ts';
import { modelRow, openModels } from './models-screen.ts';

const LEGACY_MODEL = 'gpt-6-sol';

async function seedLegacyModel(): Promise<void> {
  await resetTestDatabase({ onboarded: true, connected: ['codex'], catalog: true });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE provider_capabilities SET models = (
         SELECT jsonb_agg(
           CASE WHEN model->>'id' = $1 THEN model || '{"legacy": "Legacy"}'::jsonb ELSE model END
           ORDER BY (model->>'id' = $1), position)
         FROM jsonb_array_elements(models) WITH ORDINALITY AS listed(model, position))
       WHERE provider = 'codex'`,
      [LEGACY_MODEL],
    );
  } finally {
    await db.end();
  }
}

test.beforeEach(seedLegacyModel);

test('the Models tab lists a legacy model as offered, tagged Legacy, after the current ones', async ({
  page,
}) => {
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  const offered = codex.getByRole('list', { name: 'Codex models', exact: true });
  const legacy = modelRow(offered, 'GPT-6 Sol');
  await expect(legacy).toContainText('Legacy');
  await expect(legacy).not.toContainText('not offered');
  await expect(legacy.locator('.mc-tag.default')).toHaveCount(0);
  const names = await offered.locator('.mc-name').allTextContents();
  expect(names.indexOf('GPT-6 Sol')).toBeGreaterThan(names.indexOf('GPT-6 Astra'));
  const scan = await new AxeBuilder({ page }).include('.mc-rows').analyze();
  expect(scan.violations.map((violation) => violation.id)).toEqual([]);
});

test('the model picker lists the legacy model last with its tag and lets you pick it', async ({
  page,
}) => {
  await page.goto('/');
  await openDestination(page, 'Home');
  await newChatBox(page);
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  const panel = page.getByRole('dialog', { name: 'Model, effort, and permissions' });
  const models = panel.getByRole('radiogroup', { name: 'Codex model' });
  const legacy = models.getByRole('radio').last();
  await expect(legacy).toContainText('6 Sol');
  await expect(legacy).toContainText('Legacy');
  await expect(models.getByRole('radio', { checked: true })).not.toContainText('Legacy');
  await legacy.focus();
  await page.keyboard.press('Enter');
  await expect(legacy).toHaveAttribute('aria-checked', 'true');
});

test('one line names the installed Codex and offers the model check when it is out of date', async ({
  page,
}) => {
  await page.route('**/api/model-cards', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { providers: { provider: { provider: string } }[] };
    const providers = body.providers.map((view) =>
      view.provider.provider === 'codex'
        ? { ...view, cli: { command: 'codex', version: '0.150.0', outdated: true } }
        : view,
    );
    await route.fulfill({ response, json: { ...body, providers } });
  });
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  const line = codex.getByRole('note').filter({ hasText: 'codex update' });
  await expect(line).toContainText(
    'Codex 0.150.0 is installed. Updating Codex (codex update) may add models.',
  );
  await expect(line.getByRole('button', { name: 'Check for new models' })).toBeVisible();
});
