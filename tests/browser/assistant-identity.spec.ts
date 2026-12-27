import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

const IDENTITY = '/api/spark-assistant/identity';
const island = (page: Page) => page.getByRole('region', { name: 'Spark Island' });

async function openSection(page: Page) {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Assistant' })
    .click();
  await page.locator('summary').filter({ hasText: 'Edit' }).click();
  return page.getByRole('dialog', { name: 'Assistant' });
}

function identitySaved(page: Page) {
  return page.waitForResponse(
    (response) => response.url().endsWith(IDENTITY) && response.request().method() === 'PUT',
  );
}

async function openAskTab(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/island');
  await expect(island(page)).toBeVisible();
  await page.keyboard.press('Alt+Space');
  await page.keyboard.press('Meta+3');
}

test('Spark assistant keeps the name and face you pick and shows them in the Ask tab', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'], catalog: true });
  const section = await openSection(page);
  const name = section.getByRole('textbox', { name: 'Assistant name' });
  const save = section.getByRole('button', { name: 'Save' });
  await expect(name).toHaveValue('');
  await expect(name).toHaveAttribute('placeholder', 'Ask Spark');
  await expect(save).toBeDisabled();

  await name.fill('Juniper');
  const named = identitySaved(page);
  await name.press('Enter');
  expect((await named).ok()).toBe(true);
  await expect(save).toBeDisabled();
  await expect(name).toBeFocused();

  const change = section.getByRole('button', { name: 'Change face' });
  await expect(change).toHaveAttribute('aria-expanded', 'false');
  await change.focus();
  await page.keyboard.press('Enter');
  await expect(change).toHaveAttribute('aria-expanded', 'true');
  const picker = section.getByRole('group', { name: 'Assistant face' });
  const faced = identitySaved(page);
  await picker.getByRole('radio', { name: 'Cloud' }).click();
  expect((await faced).ok()).toBe(true);
  await expect(picker.getByRole('radio', { name: 'Cloud' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(section.getByRole('button', { name: 'Use Scout' })).toBeVisible();

  await page.reload();
  const again = await openSection(page);
  await expect(again.getByRole('textbox', { name: 'Assistant name' })).toHaveValue('Juniper');
  const stored = await (await page.request.get('/api/spark-assistant/settings')).json();
  expect(stored.identity.name).toBe('Juniper');
  expect(stored.identity.face.shape).toBe('cloud');

  await openAskTab(page);
  const who = island(page).locator('.isl-ask-who');
  await expect(who).toHaveText('Juniper');
  await expect(who.locator('.tm-face')).toBeVisible();
  await expect(island(page).getByRole('textbox', { name: 'Ask Juniper' })).toBeFocused();
});

test('Spark assistant refuses a name a Spark already has and goes back to Ask Spark when cleared', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'], catalog: true });
  const created = await page.request.post('/api/teammates', { data: { name: 'Code Review' } });
  expect(created.status()).toBe(201);
  const section = await openSection(page);
  const name = section.getByRole('textbox', { name: 'Assistant name' });

  await name.fill('code review');
  const refused = identitySaved(page);
  await section.getByRole('button', { name: 'Save' }).click();
  expect((await refused).status()).toBe(409);
  await expect(
    section.getByText('There is already a Spark named Code Review. Pick another name.'),
  ).toBeVisible();
  await expect(name).toHaveAttribute('aria-invalid', 'true');

  await name.fill('Juniper');
  const named = identitySaved(page);
  await name.press('Enter');
  expect((await named).ok()).toBe(true);
  await name.fill('');
  const cleared = identitySaved(page);
  await name.press('Enter');
  expect((await cleared).ok()).toBe(true);

  await openAskTab(page);
  await expect(island(page).locator('.isl-ask-who')).toHaveCount(0);
  await expect(island(page).getByRole('textbox', { name: 'Ask Spark' })).toBeFocused();
});
