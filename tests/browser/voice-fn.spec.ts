import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { installFakeVoice, voiceCalls } from './fake-voice.ts';
import { openSettingsTab } from './command-menu.ts';

test('with 🌐 in use, Fn twice asks for Accessibility to take the key', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { enabled: true });
  await page.goto('/');
  await openSettingsTab(page, 'Assistant');
  const settings = page.getByRole('dialog', { name: 'Assistant' });
  await expect(settings.getByText(/Allow Accessibility for Spark Outpost/)).toBeVisible();
  await settings.getByRole('button', { name: 'Open Accessibility settings' }).click();
  const opened = (await voiceCalls(page)).filter((call) => call.op === 'openSettings');
  expect(opened.at(-1)?.args).toEqual(['accessibility']);
});

test('with Accessibility, Fn twice says Spark takes 🌐 while Voice uses it', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { enabled: true, accessibility: true, islandOff: true });
  await page.goto('/');
  await openSettingsTab(page, 'Assistant');
  const settings = page.getByRole('dialog', { name: 'Assistant' });
  await expect(settings.getByText(/Picking Fn twice lets Spark take 🌐/)).toBeVisible();
  await settings.getByRole('radio', { name: 'Use Fn twice' }).check();
  await expect(settings.getByText('Fn active')).toBeVisible();
  await expect(settings.getByText(/Close Settings and double-tap/)).toBeVisible();
  await page.evaluate(() => (window as unknown as { voiceFnPress(): void }).voiceFnPress());
  await expect(settings.getByText('Fn detected')).toBeVisible();
  await expect(settings.getByText(/Spark takes the 🌐 key from macOS/)).toBeVisible();
});

test('when Spark cannot take 🌐, Fn twice says it is off and names the key shortcut', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { enabled: true, accessibility: true, tapFails: true });
  await page.goto('/');
  await openSettingsTab(page, 'Assistant');
  const settings = page.getByRole('dialog', { name: 'Assistant' });
  await settings.getByRole('radio', { name: 'Use Fn twice' }).check();
  await expect(settings.getByText('Fn inactive')).toBeVisible();
  await settings.getByRole('button', { name: 'Reconnect Fn' }).click();
  await expect
    .poll(async () => (await voiceCalls(page)).filter((call) => call.op === 'update').length)
    .toBe(2);
  await expect(settings.getByText(/Spark couldn't take the 🌐 key from macOS/)).toBeVisible();
  await expect(settings.getByText(/Picking Fn twice lets Spark take 🌐/)).toHaveCount(0);
});
