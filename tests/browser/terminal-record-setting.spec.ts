import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

test('Record Terminal sessions like chats starts on and stays as the user leaves it', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Chats & autonomy' })
    .click();
  await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
  const settings = page.getByRole('dialog', { name: 'Chats & autonomy' });
  const toggle = settings.getByRole('switch', { name: 'Record Terminal sessions like chats' });
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(
    'New Claude turns keep commands, replies, changed files and an audit.',
  );
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/profile') && response.ok(),
  );
  await toggle.focus();
  await page.keyboard.press('Space');
  await saved;
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(
    'Terminal sessions keep state, tool names and times, tokens and cost.',
  );
  await page.reload();
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Chats & autonomy' })
    .click();
  await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
  await expect(toggle).not.toBeChecked();
  const profile = (await (await page.request.get('/api/setup')).json()).profile;
  expect(profile.terminalRecordLikeChat).toBe(false);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect
    .poll(async () => (await (await page.request.get('/api/setup')).json()).profile)
    .toMatchObject({ terminalRecordLikeChat: true });
});
