import { openDestination } from './command-menu.ts';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { newChatBox } from './home-kit.ts';
import { modelRow, openModels } from './models-screen.ts';

const NO_FAST_MODEL = 'gpt-6-luna';
const ADAPTER_OPTION = {
  type: 'boolean',
  id: 'fast-mode',
  name: 'Fast mode',
  description: '1.5x speed, increased usage',
  category: 'model_config',
  currentValue: false,
};

async function seedFastModels(): Promise<void> {
  await resetTestDatabase({ onboarded: true, connected: ['codex'], catalog: true });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE provider_capabilities SET config_options = $2, model_facts = (
         SELECT jsonb_object_agg(model->>'id', jsonb_build_object('fast', model->>'id' <> $1))
         FROM jsonb_array_elements(models) AS listed(model))
       WHERE provider = 'codex'`,
      [NO_FAST_MODEL, JSON.stringify([ADAPTER_OPTION])],
    );
  } finally {
    await db.end();
  }
}

async function openPicker(page: Page) {
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  const panel = page.getByRole('dialog', { name: 'Model, effort, and permissions' });
  await expect(panel.getByRole('radiogroup', { name: 'Codex model' })).toBeVisible();
  return panel;
}

test.beforeEach(seedFastModels);

test('Fast mode is one switch beside model and effort, kept per chat and hidden for a model without it', async ({
  page,
}) => {
  await page.goto('/');
  await openDestination(page, 'Home');
  await newChatBox(page);
  const panel = await openPicker(page);
  const fast = panel.getByRole('switch', { name: 'Fast mode' });
  await expect(fast).toHaveAttribute('aria-checked', 'false');
  await expect(panel.getByRole('tab', { name: /Options/ })).toHaveCount(0);
  await expect(panel.getByText('Fast mode')).toHaveCount(1);
  await expect(panel.getByText('1.5x speed')).toHaveCount(0);

  await fast.focus();
  await page.keyboard.press('Space');
  await expect(fast).toHaveAttribute('aria-checked', 'true');
  const trigger = page.getByRole('button', { name: /^Model and effort/ });
  await expect(trigger).toContainText('Fast');
  const scan = await new AxeBuilder({ page }).include('.mpop.picker').analyze();
  expect(scan.violations.map((violation) => violation.id)).toEqual([]);

  await panel.getByRole('tab', { name: /Effort/ }).click();
  await expect(panel.getByRole('switch', { name: 'Fast mode' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  await page.reload();
  await expect(page.getByRole('button', { name: /^Model and effort/ })).toContainText('Fast');

  const reopened = await openPicker(page);
  await reopened.getByRole('radio', { name: /6 Luna/ }).click();
  await expect(reopened.getByRole('switch', { name: 'Fast mode' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Model and effort/ })).not.toContainText('Fast');
});

test('the Models tab marks the models that offer Fast', async ({ page }) => {
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  const offered = codex.getByRole('list', { name: 'Codex models', exact: true });
  await expect(
    modelRow(offered, 'GPT-6 Astra').locator('.mc-tag', { hasText: 'Fast' }),
  ).toBeVisible();
  await expect(modelRow(offered, 'GPT-6 Luna').locator('.mc-tag', { hasText: 'Fast' })).toHaveCount(
    0,
  );
});
