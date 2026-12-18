import { expect, type Locator, type Page } from '@playwright/test';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';

export async function openModels(page: Page): Promise<Locator> {
  await openChats(page);
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'AI providers' })
    .click();
  await page.getByRole('radio', { name: 'Models' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI providers' });
  await expect(dialog).toBeVisible();
  return dialog;
}

export const modelRow = (scope: Locator, name: string | RegExp): Locator =>
  scope.getByRole('listitem').filter({ has: scope.page().locator('.mc-name', { hasText: name }) });
