import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

test('Code Mode starts on and keeps the user’s choice after reload', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.goto('/');
  const openSettings = async () => {
    await clickSettings(page);
    await page
      .getByRole('dialog', { name: 'General' })
      .getByRole('tab', { name: 'Chats & autonomy' })
      .click();
    await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
  };
  await openSettings();
  const toggle = page
    .getByRole('dialog', { name: 'Chats & autonomy' })
    .getByRole('switch', { name: 'Code Mode', exact: true });
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await expect
    .poll(async () => (await (await page.request.get('/api/setup')).json()).profile.codeMode)
    .toBe(false);
  await page.reload();
  await openSettings();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect
    .poll(async () => (await (await page.request.get('/api/setup')).json()).profile.codeMode)
    .toBe(true);
});
