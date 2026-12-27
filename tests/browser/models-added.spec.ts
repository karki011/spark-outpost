import { expect, test, type Locator, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { modelRow, openModels } from './models-screen.ts';
import { asPairedPhone } from './paired-phone.ts';
import { expectNoSidewaysScroll, openSettings, openTouch } from './responsive-kit.ts';

const NOVA = { id: 'gpt-7-nova', label: 'GPT-7 Nova', description: 'New this week' };

interface Added {
  tier: string;
  note: string;
}

async function seedNova(added: Added | null = null): Promise<void> {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE provider_capabilities SET models = models || $1::jsonb WHERE provider = 'codex'`,
      [JSON.stringify([NOVA])],
    );
    if (!added) return;
    await db.query(
      `INSERT INTO added_models (workspace_id, provider, model, tier, note)
       SELECT workspace_id, 'codex', $1, $2, $3 FROM provider_capabilities
       WHERE provider = 'codex'`,
      [NOVA.id, added.tier, added.note],
    );
  } finally {
    await db.end();
  }
}

function watchSaves(page: Page): string[] {
  const saves: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith('/api/model-cards/codex/added')) {
      saves.push(request.postData() ?? '');
    }
  });
  return saves;
}

const saved = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/model-cards/codex/added') &&
      response.request().method() === 'PUT',
  );

const codexOf = (dialog: Locator) => dialog.getByRole('region', { name: 'Codex' });

const mainList = (codex: Locator) => codex.getByRole('list', { name: 'Codex models', exact: true });

const noCardList = (codex: Locator) =>
  codex.getByRole('list', { name: 'Codex models with no card yet' });

const sizeOf = (sheet: Locator, name: string) =>
  sheet.getByRole('radiogroup', { name: 'Size' }).getByRole('radio', { name, exact: true });

test('a model with no card is added from the keyboard and is kept', async ({ page }) => {
  await seedNova();
  const saves = watchSaves(page);
  const codex = codexOf(await openModels(page));
  const add = codex.getByRole('button', { name: 'Add GPT-7 Nova' });
  await expect(add).toHaveText('Add');
  await add.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Add GPT-7 Nova' });
  await expect(sheet.getByRole('heading', { name: 'Add GPT-7 Nova' })).toBeVisible();
  await expect(sheet.getByRole('radio')).toHaveText([
    'SmallFast and cheap; search and checks',
    'MidEveryday work',
    'TopComplex and risky work',
    'FrontierThe strongest; costs the most',
  ]);
  await expect(sizeOf(sheet, 'Small')).toBeFocused();
  await expect(sheet.getByRole('radio', { checked: true })).toHaveCount(0);

  const note = sheet.getByRole('textbox', { name: 'Note' });
  await note.focus();
  await page.keyboard.press('Enter');
  await expect(sheet.getByText('Choose a size.')).toBeVisible();
  await expect(sizeOf(sheet, 'Small')).toBeFocused();
  expect(saves).toEqual([]);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(sizeOf(sheet, 'Mid')).toBeChecked();
  await expect(sizeOf(sheet, 'Mid')).toBeFocused();
  await expect(sheet.getByText('Choose a size.')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(note).toBeFocused();
  await expect(sheet.getByText(/of 120 characters/)).toHaveCount(0);
  await page.keyboard.type('n'.repeat(100));
  await expect(sheet.getByText('100 of 120 characters')).toBeVisible();
  await note.fill('  Our early access model  ');
  const response = saved(page);
  await page.keyboard.press('Enter');
  expect((await response).ok()).toBe(true);
  expect(saves.map((body) => JSON.parse(body) as unknown)).toEqual([
    { model: 'gpt-7-nova', tier: 'mid', note: 'Our early access model' },
  ]);

  await expect(sheet).toHaveCount(0);
  const list = mainList(codex);
  const nova = modelRow(list, 'GPT-7 Nova');
  await expect(codex.getByRole('button', { name: 'Change GPT-7 Nova' })).toBeFocused();
  await expect(nova.locator('.mc-tag.added')).toHaveText('Added by you');
  await expect(nova.locator('.mc-tag.added svg')).toBeVisible();
  await expect(nova.locator('.mc-purpose')).toHaveText('Our early access model');
  await expect(nova.locator('.mc-price')).toHaveText('No price yet');
  await expect(list.locator('.mc-name')).toHaveText([
    'GPT-6 Luna',
    'GPT-6 Sol',
    'GPT-7 Nova',
    'GPT-6 Astra',
  ]);
  await expect(codex.getByRole('heading', { name: 'No card yet' })).toHaveCount(0);
  await expect(codex.getByRole('button', { name: 'Add GPT-7 Nova' })).toHaveCount(0);

  await page.reload();
  const again = codexOf(await openModels(page));
  const kept = modelRow(mainList(again), 'GPT-7 Nova');
  await expect(kept.locator('.mc-tag.added')).toHaveText('Added by you');
  await expect(kept.locator('.mc-purpose')).toHaveText('Our early access model');
  const row = kept.getByRole('button', { name: /^GPT-7 Nova/ });
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(kept.locator('.mc-facts')).toHaveText('SizeMidNoteOur early access model');
});

test('an added model can be changed, and Remove puts it back under No card yet', async ({
  page,
}) => {
  await seedNova({ tier: 'small', note: '' });
  const saves = watchSaves(page);
  const codex = codexOf(await openModels(page));
  const list = mainList(codex);
  const nova = modelRow(list, 'GPT-7 Nova');
  await expect(nova.locator('.mc-purpose')).toHaveText('Added by you');
  await expect(list.locator('.mc-name').first()).not.toHaveText('GPT-6 Astra');
  await nova.getByRole('button', { name: /^GPT-7 Nova/ }).click();
  await expect(nova.locator('.mc-facts')).toHaveText('SizeSmallNoteNone');
  const change = nova.getByRole('button', { name: 'Change GPT-7 Nova' });
  await expect(change).toHaveText('Change…');
  await change.click();
  const sheet = page.getByRole('dialog', { name: 'Change GPT-7 Nova' });
  await expect(sizeOf(sheet, 'Small')).toBeChecked();
  await expect(sizeOf(sheet, 'Small')).toBeFocused();
  await expect(sheet.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  await sizeOf(sheet, 'Frontier').click();
  await sheet.getByRole('textbox', { name: 'Note' }).fill('Only for the hardest jobs');
  const changed = saved(page);
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await changed).ok()).toBe(true);
  await expect(sheet).toHaveCount(0);
  await expect(change).toBeFocused();
  await expect(nova.locator('.mc-facts')).toHaveText('SizeFrontierNoteOnly for the hardest jobs');
  await expect(nova.locator('.mc-purpose')).toHaveText('Only for the hardest jobs');
  await expect(list.locator('.mc-name').last()).toHaveText('GPT-7 Nova');

  const removed = saved(page);
  const remove = nova.getByRole('button', { name: 'Remove GPT-7 Nova' });
  await expect(remove).toHaveText('Remove');
  await remove.focus();
  await page.keyboard.press('Enter');
  expect((await removed).ok()).toBe(true);
  expect(saves.map((body) => JSON.parse(body) as unknown)).toEqual([
    { model: 'gpt-7-nova', tier: 'frontier', note: 'Only for the hardest jobs' },
    { model: 'gpt-7-nova', tier: null, note: '' },
  ]);
  await expect(modelRow(list, 'GPT-7 Nova')).toHaveCount(0);
  await expect(modelRow(noCardList(codex), 'GPT-7 Nova')).toHaveText('GPT-7 NovaNo details yetAdd');
  await expect(codex.getByRole('button', { name: 'Add GPT-7 Nova' })).toBeFocused();

  await page.reload();
  const again = codexOf(await openModels(page));
  await expect(modelRow(noCardList(again), 'GPT-7 Nova')).toBeVisible();
  await expect(modelRow(mainList(again), 'GPT-7 Nova')).toHaveCount(0);
});

test('an added model that fills a slot carries the slot’s badge', async ({ page }) => {
  await seedNova({ tier: 'top', note: '' });
  const codex = codexOf(await openModels(page));
  const light = codex
    .getByRole('group', { name: 'Delegated work' })
    .getByRole('button', { name: 'Light model' });
  await light.click();
  await page
    .getByRole('menu', { name: 'Light model' })
    .getByRole('menuitemradio', { name: 'GPT-7 Nova', exact: true })
    .click();
  await expect(light).toHaveText('GPT-7 Nova');
  const nova = modelRow(mainList(codex), 'GPT-7 Nova');
  await expect(nova.locator('.mc-tag.slot').filter({ hasText: 'Light work' })).toBeVisible();
  await expect(nova.locator('.mc-tag').first()).toHaveText('Added by you');
});

test('Cancel and Escape close the dialog, save nothing and give focus back', async ({ page }) => {
  await seedNova();
  const saves = watchSaves(page);
  const dialog = await openModels(page);
  const codex = codexOf(dialog);
  const add = codex.getByRole('button', { name: 'Add GPT-7 Nova' });
  const sheet = page.getByRole('dialog', { name: 'Add GPT-7 Nova' });

  await add.click();
  await sizeOf(sheet, 'Top').click();
  await sheet.getByRole('textbox', { name: 'Note' }).fill('Not kept');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(add).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(sheet.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  await sizeOf(sheet, 'Mid').click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(dialog).toBeVisible();

  expect(saves).toEqual([]);
  await expect(modelRow(mainList(codex), 'GPT-7 Nova')).toHaveCount(0);
  await page.reload();
  const again = codexOf(await openModels(page));
  await expect(modelRow(noCardList(again), 'GPT-7 Nova')).toBeVisible();
});

test('a save that fails keeps the dialog open and says why', async ({ page }) => {
  await seedNova();
  await page.route('**/api/model-cards/codex/added', (route) =>
    route.fulfill({ status: 400, json: { error: 'This agent doesn’t offer that model.' } }),
  );
  const codex = codexOf(await openModels(page));
  await codex.getByRole('button', { name: 'Add GPT-7 Nova' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add GPT-7 Nova' });
  await sizeOf(sheet, 'Top').click();
  await sheet.getByRole('textbox', { name: 'Note' }).fill('Kept in the field');
  await sheet.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(sheet.getByRole('alert')).toHaveText('This agent doesn’t offer that model.');
  await expect(sizeOf(sheet, 'Top')).toBeChecked();
  await expect(sheet.getByRole('textbox', { name: 'Note' })).toHaveValue('Kept in the field');
  await expect(sheet.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
  await expect(modelRow(noCardList(codex), 'GPT-7 Nova')).toBeVisible();
});

test('a paired device sees added models and has no Add, Change or Remove', async ({ page }) => {
  await seedNova({ tier: 'mid', note: 'Shared note' });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE provider_capabilities SET models = models || $1::jsonb WHERE provider = 'codex'`,
      [JSON.stringify([{ id: 'gpt-7-pulsar', label: 'GPT-7 Pulsar', description: 'Newer' }])],
    );
  } finally {
    await db.end();
  }
  await asPairedPhone(page);
  const codex = codexOf(await openModels(page));
  const pulsar = modelRow(noCardList(codex), 'GPT-7 Pulsar');
  await expect(pulsar).toHaveText('GPT-7 PulsarNo details yet');
  await expect(pulsar.getByRole('button')).toHaveCount(0);
  const nova = modelRow(mainList(codex), 'GPT-7 Nova');
  await expect(nova.locator('.mc-tag.added')).toHaveText('Added by you');
  await nova.getByRole('button', { name: /^GPT-7 Nova/ }).click();
  await expect(nova.locator('.mc-facts')).toHaveText('SizeMidNoteShared note');
  await expect(nova).toContainText('Change or remove it on your Mac.');
  await expect(codex.getByRole('button', { name: /^(Add|Change|Remove) / })).toHaveCount(0);
});

test('an added model and the Add dialog fit at 1280 by 800 and at 375px', async ({
  page,
  browser,
}) => {
  await seedNova({ tier: 'mid', note: 'n'.repeat(120) });
  const db = openTestDb();
  try {
    await db.query(
      `UPDATE provider_capabilities SET models = models || $1::jsonb WHERE provider = 'codex'`,
      [JSON.stringify([{ id: 'gpt-7-pulsar', label: 'GPT-7 Pulsar', description: 'Newer' }])],
    );
  } finally {
    await db.end();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const codex = codexOf(await openModels(page));
  await modelRow(mainList(codex), 'GPT-7 Nova')
    .getByRole('button', { name: /^GPT-7 Nova/ })
    .click();
  await expectNoSidewaysScroll(page);
  await codex.getByRole('button', { name: 'Add GPT-7 Pulsar' }).click();
  await expect(page.getByRole('dialog', { name: 'Add GPT-7 Pulsar' })).toBeVisible();
  await expectNoSidewaysScroll(page);

  const phone = await openTouch(browser, { width: 375, height: 812 }, 'chats');
  const settings = await openSettings(phone, true);
  await settings.getByRole('button', { name: 'Settings sections' }).tap();
  await phone.getByRole('tab', { name: 'AI providers' }).click();
  await phone.getByRole('radio', { name: 'Models' }).click();
  const small = codexOf(phone.getByRole('dialog', { name: 'AI providers' }));
  const list = mainList(small);
  await modelRow(list, 'GPT-7 Nova')
    .getByRole('button', { name: /^GPT-7 Nova/ })
    .click();
  await expect(small.getByRole('button', { name: 'Change GPT-7 Nova' })).toBeVisible();
  await expectNoSidewaysScroll(phone);
  expect(await list.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  const add = small.getByRole('button', { name: 'Add GPT-7 Pulsar' });
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await add.click();
  const sheet = phone.getByRole('dialog', { name: 'Add GPT-7 Pulsar' });
  await expect(sheet).toBeVisible();
  const box = (await sheet.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await expectNoSidewaysScroll(phone);
  await phone.context().close();
});
