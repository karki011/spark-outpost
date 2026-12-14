import { expect, type Locator, type Page } from '@playwright/test';

export const home = (page: Page) => page.locator('main.page', { has: page.locator('#home-title') });

export const homeSection = (page: Page, name: string | RegExp) =>
  home(page).getByRole('region', { name });

export const askBox = (page: Page) => home(page).getByRole('textbox', { name: 'Ask Spark' });

export async function newChatBox(page: Page): Promise<Locator> {
  const composer = home(page).getByRole('region', { name: 'Start a new chat' });
  if ((await composer.count()) === 0) {
    await home(page)
      .getByRole('group', { name: 'Send to' })
      .getByRole('button', { name: 'New chat' })
      .click();
  }
  await expect(composer).toBeVisible();
  return composer;
}

export async function openBrief(page: Page): Promise<void> {
  const toggle = home(page).getByRole('button', { name: 'Daily brief' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}
