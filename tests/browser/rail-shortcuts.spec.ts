import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
});

const rail = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const current = (page: Page) => rail(page).locator('[aria-current="page"]');

async function positionOf(page: Page, label: string): Promise<number> {
  await expect(rail(page).getByRole('button', { name: new RegExp(`^${label}`) })).toBeVisible();
  const labels = await rail(page).locator('.rail-btn[data-view]').allInnerTexts();
  const index = labels.findIndex((text) => text.startsWith(label));
  expect(index).toBeGreaterThanOrEqual(0);
  return index + 1;
}

test('Ctrl+Alt+digit jumps to the matching left bar item', async ({ page }) => {
  await page.goto('/');
  const tickets = await positionOf(page, 'Tickets');
  const chats = await positionOf(page, 'Camps');
  const home = await positionOf(page, 'Home');

  await page.keyboard.press(`Control+Alt+Digit${tickets}`);
  await expect(current(page)).toContainText('Tickets');
  await page.keyboard.press(`Control+Alt+Digit${chats}`);
  await expect(current(page)).toContainText('Camps');
  await page.keyboard.press(`Control+Alt+Digit${home}`);
  await expect(current(page)).toContainText('Home');
});

test('shows the chord in each button title', async ({ page }) => {
  await page.goto('/');
  const chats = rail(page).getByRole('button', { name: /^Camps/ });
  await expect(chats).toHaveAttribute('title', /^Camps · Ctrl Alt \d$/);
  await expect(chats).toHaveAttribute('aria-keyshortcuts', /^Control\+Alt\+\d$/);
});

test('works from the composer without typing into it', async ({ page }) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.click();
  await input.pressSequentially('keep');
  const chats = await positionOf(page, 'Camps');
  const tickets = await positionOf(page, 'Tickets');

  await page.keyboard.press(`Control+Alt+Digit${chats}`);
  await expect(current(page)).toContainText('Camps');
  await expect(input).toHaveValue('keep');

  await page.keyboard.press(`Control+Alt+Digit${tickets}`);
  await expect(current(page)).toContainText('Tickets');
});

test('the digits after the left bar items reach the places in More', async ({ page }) => {
  await page.goto('/');
  await positionOf(page, 'Home');
  const labels = await rail(page).locator('.rail-btn[data-view]').allInnerTexts();
  const places = ['Sparks', 'Map', 'Analytics', 'Docs'].slice(0, 9 - labels.length);
  expect(places.length).toBeGreaterThan(0);
  await page.keyboard.press(`Control+Alt+Digit${labels.length}`);
  await expect(current(page)).toHaveText(labels.at(-1)!);
  const more = rail(page).getByRole('button', { name: /^More/ });
  for (const [index, place] of places.entries()) {
    await page.keyboard.press(`Control+Alt+Digit${labels.length + index + 1}`);
    await expect(more).toHaveAccessibleName(`More, showing ${place}`);
  }
});
