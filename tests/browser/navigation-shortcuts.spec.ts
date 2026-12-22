import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { openCommands, seedPins } from './command-menu.ts';

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await seedPins(page, 'tickets', 'home', 'analytics', 'map', 'docs', 'sparks');
});

const current = (page: Page) =>
  page.getByRole('navigation', { name: 'Workspace' }).locator('.rail-item[aria-current="page"]');

async function positionOf(page: Page, label: string) {
  const menu = await openCommands(page);
  const keys = await menu
    .getByRole('button', { name: label, exact: true })
    .locator('small')
    .innerText();
  await page.keyboard.press('Escape');
  return /(\d)$/.exec(keys)![1];
}

test('The platform shortcut jumps to the destination shown in search', async ({ page }) => {
  await page.goto('/');
  const tickets = await positionOf(page, 'Tickets');
  const chats = await positionOf(page, 'Camps');
  const home = await positionOf(page, 'Home');

  await page.keyboard.press(`ControlOrMeta+Alt+Digit${tickets}`);
  await expect(current(page)).toHaveAccessibleName('Tickets');
  await page.keyboard.press(`ControlOrMeta+Alt+Digit${chats}`);
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await page.keyboard.press(`ControlOrMeta+Alt+Digit${home}`);
  await expect(current(page)).toHaveAccessibleName('Home');
});

test('shows pinned shortcuts in a right-side tooltip on hover and focus', async ({ page }) => {
  await page.goto('/');
  const tickets = page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: /^Tickets/ });
  const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
  await tickets.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveAttribute('data-placed', 'right');
  await expect(tip).toHaveText(mac ? /^Tickets · ⌥⌘\d$/ : /^Tickets · Ctrl Alt \d$/);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await page.mouse.move(300, 300);
  await page.keyboard.press('Tab');
  await tickets.focus();
  await expect(tip).toContainText('Tickets');
  for (const name of ['More', 'Settings']) {
    await page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name, exact: true })
      .hover();
    await expect(tip).toHaveText(name);
  }
  await page.keyboard.press('Tab');
  await tickets.focus();
  await expect(tip).toContainText('Tickets');
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'More', exact: true })
    .hover();
  await expect(tip).toHaveText('More');
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Search & commands' });
  await expect(palette).toBeVisible();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(tickets).toHaveAttribute(
    'aria-keyshortcuts',
    mac ? /^Alt\+Meta\+\d$/ : /^Control\+Alt\+\d$/,
  );
});

test('works from the composer without typing into it', async ({ page }) => {
  await openChats(page);
  const chats = await positionOf(page, 'Camps');
  const tickets = await positionOf(page, 'Tickets');
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.click();
  await input.pressSequentially('keep');
  await page.keyboard.press(`ControlOrMeta+Alt+Digit${chats}`);
  await expect(input).toHaveValue('keep');
  await page.keyboard.press(`ControlOrMeta+Alt+Digit${tickets}`);
  await expect(current(page)).toHaveAccessibleName('Tickets');
});

test('the remaining digits reach pinned secondary destinations', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Sparks', 'Map', 'Analytics', 'Docs']) {
    const digit = await positionOf(page, name);
    await page.keyboard.press(`ControlOrMeta+Alt+Digit${digit}`);
    await expect(current(page)).toHaveAccessibleName(name);
  }
});
