import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

test('ACP v2 preview starts off and saves the choice across reloads', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.goto('/');
  await clickSettings(page);
  await page.getByRole('combobox', { name: 'Search settings' }).fill('ACP');
  await page.getByRole('option', { name: /^ACP v2 preview/ }).click();
  const toggle = page
    .getByRole('dialog', { name: 'Chats & autonomy' })
    .getByRole('switch', { name: 'ACP v2 preview', exact: true });
  const saved = async () => (await (await page.request.get('/api/setup')).json()).profile.acpV2;
  await expect(toggle).not.toBeChecked();
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await expect.poll(saved).toBe(true);
  await page.reload();
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Chats & autonomy' }).click();
  await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(saved).toBe(false);
});
