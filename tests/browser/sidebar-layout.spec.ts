import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { openChats, openSidebarFilter } from './navigation.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const titles = (page: Page) => sidebar(page).locator('.pinned-chats .row .tt, .cblock .row .tt');

async function openMenu(page: Page, title: string) {
  const row = sidebar(page).getByRole('listitem').filter({ hasText: title });
  await row.hover();
  await sidebar(page)
    .getByRole('button', { name: `Options for ${title}` })
    .click();
  return page.getByRole('menu', { name: `Options for ${title}` });
}

test('scrolling the sidebar reaches a chat past the first 500', async ({ page }) => {
  test.setTimeout(180_000);
  const count = 520;
  await seedChats(
    Array.from({ length: count }, (_, index) => ({
      title: `Seeded chat ${index + 1}`,
      run: { status: 'succeeded' as const },
    })),
  );
  await page.goto('/');
  await openChats(page);
  await expect(titles(page).first()).toBeVisible();
  await expect
    .poll(
      async () => {
        const more = sidebar(page).locator('.older-chats');
        if (await more.count()) await more.scrollIntoViewIfNeeded();
        return titles(page).count();
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBeGreaterThan(500);
});

test('New chat sits above the chat list and has a shortcut', async ({ page }) => {
  await seedChats([{ title: 'Old chat' }]);
  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText('Old chat');
  const button = sidebar(page).getByRole('button', { name: 'New chat', exact: true });
  const list = await sidebar(page).locator('.list').boundingBox();
  const box = await button.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(list!.y);
  await expect(button).toHaveAttribute('title', /New chat \((⌘⇧O|Ctrl Shift O)\)/);

  await expect(button).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+Shift\+O$/);

  await page.getByRole('textbox', { name: 'Message' }).focus();
  await page.keyboard.press('ControlOrMeta+Shift+O');
  await expect(page.locator('.chat-title')).toHaveText('New chat');
});

test('the sidebar resizes by drag and keyboard, remembers it, and resets', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openChats(page);
  const handle = page.getByRole('separator', { name: 'Resize sidebar' });
  const width = async () => Math.round((await sidebar(page).boundingBox())!.width);
  expect(await width()).toBe(300);

  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 63, box.y + 200, { steps: 5 });
  await page.mouse.up();
  expect(await width()).toBe(360);

  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect(await width()).toBe(344);
  await page.keyboard.press('End');
  expect(await width()).toBe(420);
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await page.reload();
  expect(await width()).toBe(420);

  await handle.dblclick();
  expect(await width()).toBe(300);
  await handle.focus();
  await page.keyboard.press('Home');
  expect(await width()).toBe(240);

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(handle).toHaveCount(0);
});

test('pinned chats reorder from the menu and by dragging the grip', async ({ page }) => {
  await seedChats([{ title: 'Alpha' }, { title: 'Beta' }, { title: 'Gamma' }]);
  await openChats(page);
  for (const title of ['Gamma', 'Beta', 'Alpha']) {
    await (await openMenu(page, title)).getByRole('menuitem', { name: 'Pin' }).click();
  }
  await expect(titles(page)).toHaveText(['Alpha', 'Beta', 'Gamma']);

  const menu = await openMenu(page, 'Alpha');
  await expect(menu.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await menu.getByRole('menuitem', { name: 'Move down' }).click();
  await expect(titles(page)).toHaveText(['Beta', 'Alpha', 'Gamma']);
  await page.reload();
  await expect(titles(page)).toHaveText(['Beta', 'Alpha', 'Gamma']);

  const gamma = sidebar(page).locator('.row', { hasText: 'Gamma' });
  await gamma.hover();
  const grip = (await gamma.locator('.rgrip').boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 20; step++) await page.mouse.move(x, y - step * 5);
  await page.mouse.up();
  await expect(titles(page)).toHaveText(['Gamma', 'Beta', 'Alpha']);
  await page.reload();
  await expect(titles(page)).toHaveText(['Gamma', 'Beta', 'Alpha']);
});

test('a hidden sidebar shows while the pointer is over it and hides when it leaves', async ({
  page,
}) => {
  await seedChats([{ title: 'First chat' }, { title: 'Second chat' }]);
  await openChats(page);
  const side = page.locator('nav.side');
  await sidebar(page).getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(side).toHaveAttribute('inert', '');

  await page.getByRole('button', { name: 'Show sidebar' }).hover();
  await expect(side).toHaveClass(/peek/);
  await expect(side).not.toHaveAttribute('inert', '');
  await expect(sidebar(page).getByRole('button', { name: 'Keep sidebar open' })).toBeVisible();

  await sidebar(page).getByText('First chat').click();
  await expect(page.locator('.chat-title')).toHaveText('First chat');
  await expect(side).toHaveClass(/peek/);

  const main = await page.locator('.view .main').first().boundingBox();
  await page.mouse.move(main!.x + main!.width - 40, main!.y + main!.height / 2);
  await expect(side).not.toHaveClass(/peek/);
  await expect(side).toHaveAttribute('inert', '');
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();

  await page.mouse.move(2 + (await page.locator('.view').boundingBox())!.x, main!.y + 200);
  await expect(side).toHaveClass(/peek/);
  await page.keyboard.press('Escape');
  await expect(side).not.toHaveClass(/peek/);

  await page.mouse.move(main!.x + main!.width - 40, main!.y + main!.height / 2);
  await page.getByRole('button', { name: 'Show sidebar' }).hover();
  await expect(side).toHaveClass(/peek/);
  await openSidebarFilter(page);
  await sidebar(page)
    .getByRole('searchbox')
    .or(sidebar(page).getByRole('textbox'))
    .first()
    .fill('First');
  await page.mouse.move(main!.x + main!.width - 40, main!.y + main!.height / 2);
  await page.waitForTimeout(700);
  await expect(side).toHaveClass(/peek/);
  await page
    .locator('body')
    .click({ position: { x: main!.x + main!.width - 40, y: main!.y + 300 } });
  await expect(side).not.toHaveClass(/peek/);

  await page.getByRole('button', { name: 'Show sidebar' }).hover();
  await expect(side).toHaveClass(/peek/);
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(side).not.toHaveClass(/peek/);
  await page.mouse.move(500, 400);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(400);
  await expect(side).not.toHaveClass(/peek/);

  await page.getByRole('button', { name: 'Show sidebar' }).hover();
  await sidebar(page).getByRole('button', { name: 'Keep sidebar open' }).click();
  await expect(side).not.toHaveClass(/peek/);
  await expect(sidebar(page).getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
});
