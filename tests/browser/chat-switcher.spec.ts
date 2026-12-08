import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { keptToday, seedChats } from './sidebar-seed.ts';

const switcher = (page: Page) => page.getByRole('dialog', { name: 'Switch chat' });
const rows = (page: Page) => switcher(page).getByRole('option');
const titles = (page: Page) => switcher(page).locator('.sp-title');
const chosen = (page: Page) => switcher(page).locator('[aria-selected="true"] .sp-title');
const openChat = (page: Page) =>
  page.getByRole('navigation', { name: 'Chats' }).locator('[aria-current="page"]');
const message = (page: Page) => page.getByRole('textbox', { name: 'Message' });

async function show(page: Page, title: string) {
  await page.getByRole('navigation', { name: 'Chats' }).getByText(title, { exact: true }).click();
  await expect(openChat(page)).toContainText(title);
}

async function seed(count = 0) {
  const extra = Array.from({ length: count }, (_, index) => ({
    title: `Extra chat ${index + 1}`,
    minutesAgo: 20 + index,
  }));
  await seedChats(
    keptToday([
      {
        title: 'Deploy the site',
        run: { status: 'awaiting_approval' },
        approval: { kind: 'execute', title: 'pnpm deploy', command: 'pnpm deploy' },
        minutesAgo: 6,
      },
      { title: 'Fix billing totals', run: { status: 'running' }, minutesAgo: 3 },
      { title: 'Tidy the README', run: { status: 'succeeded' }, minutesAgo: 2 },
      { title: 'Sketch the pricing page', minutesAgo: 1 },
      { title: 'Old launch notes', archived: true, minutesAgo: 90 },
      ...extra,
    ]),
  );
}

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }),
  );
});

test('a quick press goes back to the chat shown before, and again returns', async ({ page }) => {
  await seed();
  await openChats(page);
  await show(page, 'Tidy the README');
  await show(page, 'Fix billing totals');

  await page.keyboard.press('Meta+Backquote');
  await expect(switcher(page)).toHaveCount(0);
  await expect(openChat(page)).toContainText('Tidy the README');
  await expect(message(page)).toBeFocused();

  await page.keyboard.press('Meta+Backquote');
  await expect(openChat(page)).toContainText('Fix billing totals');
});

test('holding the key lists chats by last shown, and release opens the chosen one', async ({
  page,
}) => {
  await seed();
  await openChats(page);
  await show(page, 'Tidy the README');
  await show(page, 'Fix billing totals');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(switcher(page)).toBeVisible();
  await expect(titles(page).first()).toHaveText('Fix billing totals');
  await expect(titles(page).nth(1)).toHaveText('Tidy the README');
  await expect(titles(page)).toHaveCount(4);
  await expect(switcher(page)).not.toContainText('Old launch notes');
  await expect(chosen(page)).toHaveText('Tidy the README');
  await expect(rows(page).filter({ hasText: 'Deploy the site' })).toContainText(
    'Asking permission',
  );
  await expect(switcher(page).getByRole('status')).toContainText('Tidy the README');

  await page.keyboard.press('Backquote');
  await expect(rows(page).nth(2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Shift+Backquote');
  await expect(chosen(page)).toHaveText('Tidy the README');
  await page.keyboard.press('KeyN');
  await expect(chosen(page)).toHaveText('Deploy the site');
  await page.keyboard.up('Meta');

  await expect(switcher(page)).toHaveCount(0);
  await expect(openChat(page)).toContainText('Deploy the site');
});

test('Esc stays on the chat, a number opens that row and K opens Sessions', async ({ page }) => {
  await seed();
  await openChats(page);
  await show(page, 'Tidy the README');
  await show(page, 'Fix billing totals');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(switcher(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(switcher(page)).toHaveCount(0);
  await page.keyboard.up('Meta');
  await expect(openChat(page)).toContainText('Fix billing totals');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await page.keyboard.press('Digit2');
  await expect(switcher(page)).toHaveCount(0);
  await page.keyboard.up('Meta');
  await expect(openChat(page)).toContainText('Tidy the README');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Meta');
  await expect(switcher(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Sessions' })).toBeVisible();
  await expect(openChat(page)).toContainText('Tidy the README');
});

test('more than eight chats scroll as the choice moves past the last row', async ({ page }) => {
  await seed(8);
  await openChats(page);
  await show(page, 'Fix billing totals');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(rows(page)).toHaveCount(8);
  await expect(switcher(page).locator('.sw-cards')).toHaveCount(0);
  await expect(switcher(page)).toContainText('4 more chats');
  for (let press = 0; press < 7; press += 1) await page.keyboard.press('Backquote');
  await expect(rows(page)).toHaveCount(8);
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
  await expect(switcher(page)).toContainText('1 earlier chat');
  await expect(switcher(page)).toContainText('3 more chats');
  await page.keyboard.press('Escape');
  await page.keyboard.up('Meta');
});

test('two chats: the list shows both and a press swaps them', async ({ page }) => {
  await seedChats(
    keptToday([
      { title: 'First chat', minutesAgo: 2 },
      { title: 'Second chat', minutesAgo: 1 },
    ]),
  );
  await openChats(page);
  await show(page, 'First chat');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(titles(page)).toHaveText(['First chat', 'Second chat']);
  await expect(chosen(page)).toHaveText('Second chat');
  await expect(switcher(page)).not.toContainText('more chat');
  await expect(switcher(page).locator('.sw-cards')).toBeVisible();
  await expect(switcher(page).locator('.sp-foot')).toContainText('1–2');
  await expect(switcher(page).locator('.sp-foot')).not.toContainText('needs you');
  await page.keyboard.press('Backquote');
  await expect(chosen(page)).toHaveText('First chat');
  await page.keyboard.press('Backquote');
  await page.keyboard.up('Meta');
  await expect(openChat(page)).toContainText('Second chat');

  await page.keyboard.press('Meta+Backquote');
  await expect(openChat(page)).toContainText('First chat');
});

test('three chats: stepping wraps, and a row past the last or N with nobody waiting changes nothing', async ({
  page,
}) => {
  await seedChats(
    keptToday([
      { title: 'First chat', minutesAgo: 3 },
      { title: 'Second chat', minutesAgo: 2 },
      { title: 'Third chat', minutesAgo: 1 },
    ]),
  );
  await openChats(page);
  await show(page, 'Second chat');

  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first()).toContainText('Second chat');
  await page.keyboard.press('Shift+Backquote');
  await page.keyboard.press('Shift+Backquote');
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('KeyN');
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Digit5');
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(switcher(page)).toHaveCount(0);
  await page.keyboard.up('Meta');
  await expect(openChat(page)).toContainText('Second chat');
});

test('one chat: the key does nothing', async ({ page }) => {
  await seedChats(keptToday([{ title: 'Only chat', minutesAgo: 1 }]));
  await openChats(page);
  await show(page, 'Only chat');
  await page.keyboard.down('Meta');
  await page.keyboard.press('Backquote');
  await expect(switcher(page)).toHaveCount(0);
  await page.keyboard.up('Meta');
  await expect(openChat(page)).toContainText('Only chat');
});
