import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { withDesktopBrowser } from './desktop-browser.ts';
import { seedChats } from './sidebar-seed.ts';
import { shot } from './responsive-kit.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await seedChats([
    { title: 'Plan the handoff', run: { status: 'succeeded' } },
    { title: 'Check usage limits', run: { status: 'succeeded' }, minutesAgo: 10 },
  ]);
});
test('desktop and phone keep independent shortcuts and preserve chat drafts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const rail = page.locator('.rail');
  const sheet = page.locator('.rail-sheet');
  const ids = () =>
    rail
      .locator('[data-view]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-view')));
  await page.locator('nav.side').getByText('Plan the handoff', { exact: true }).click();
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('Check the limits before switching providers.');
  await expect.poll(ids).toEqual(['chats', 'phone', 'sparks']);
  const labels = rail.locator('.rail-label');
  await expect(labels).toHaveText(['Camps', 'Remote', 'Sparks', 'More', 'Settings']);
  for (const label of await labels.all()) {
    await expect(label).toBeVisible();
    expect(
      await label.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 1),
    ).toBe(true);
  }
  await expect(rail.locator('.rail-bottom .rail-item').first()).toHaveAccessibleName('More');
  await shot(page, 'rail');
  await rail.click({ button: 'right' });
  await expect(sheet.getByRole('button', { name: /Remove Camps|Move Camps/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: /^Tickets/ }).click();
  await sheet.getByRole('button', { name: 'Move Tickets up' }).click();
  await sheet.getByRole('button', { name: 'Remove Remote control' }).click();
  await sheet.getByRole('button', { name: /GitHub/ }).click();
  await shot(page, 'edit-shortcuts');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(ids).toEqual(['chats', 'phone', 'sparks']);
  await expect(message).toHaveValue('Check the limits before switching providers.');
  await shot(page, 'bottom-bar');
  await rail.getByRole('button', { name: 'More' }).click();
  await shot(page, 'more');
  await sheet.getByText('Customize navigation').click();
  await sheet.getByRole('button', { name: 'Remove Remote control' }).click();
  await sheet.getByText('Save').click();
  await page.reload();
  await expect.poll(ids).toEqual(['chats', 'sparks']);
  await rail.getByRole('button', { name: 'Camps' }).click();
  await expect(page.locator('nav.side')).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await rail.getByRole('button', { name: 'More' }).click();
  await sheet.getByText('Customize navigation').click();
  await sheet.getByRole('button', { name: 'Remove Sparks' }).click();
  await sheet.getByText('Save').click();
  await expect.poll(ids).toEqual(['chats']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(ids).toEqual(['chats', 'tickets', 'sparks', 'github']);
  await rail.click({ button: 'right' });
  await sheet.getByText('Reset').click();
  await sheet.getByText('Save').click();
  await expect.poll(ids).toEqual(['chats', 'phone', 'sparks']);
  await rail.locator('.nav-user').click();
  await expect(sheet.locator('progress')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(rail.locator('.nav-user')).toBeFocused();
});

test('Camps announces pending chats and keeps an open sidebar visible', async ({ page }) => {
  await seedChats([
    {
      title: 'Review release',
      run: { status: 'awaiting_approval' },
      approval: { kind: 'clarify', title: 'Which environment?' },
    },
  ]);
  await page.goto('/');
  await page.locator('nav.side').getByText('Plan the handoff', { exact: true }).click();
  const camps = page.locator('.rail [data-view="chats"]');
  await expect(camps).toHaveAccessibleName('Camps 1 chat needs you');
  await camps.click();
  await expect(page.locator('nav.side')).toHaveJSProperty('inert', false);
  await expect(page.locator('nav.side')).toBeInViewport();
});
test('unavailable shortcuts do not displace the sixth visible pin', async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'spark-outpost.navigation.pins';
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify(['browser', 'tickets', 'docs', 'analytics', 'today', 'github', 'sparks']),
      );
  });
  await page.goto('/');
  const rail = page.locator('.rail');
  await expect(rail.locator('[data-view="sparks"]')).toBeVisible();
  await rail.click({ button: 'right' });
  const sheet = page.locator('.rail-sheet');
  await expect(sheet.getByRole('button', { name: 'Remove Browser' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Remove Sparks' }).click();
  await sheet.getByRole('button', { name: /^Home/ }).click();
  await sheet.getByText('Save').click();
  await expect(rail.locator('[data-view="home"]')).toBeVisible();
  await withDesktopBrowser(page);
  await page.reload();
  await expect(rail.locator('[data-view="browser"]')).toBeVisible();
  await expect(rail.locator('[data-view="sparks"]')).toHaveCount(0);
  await expect(rail.locator('[data-view="home"]')).toHaveCount(0);
  await rail.click({ button: 'right' });
  await sheet.getByText('Save').click();
  await expect(sheet).toHaveCount(0);
  await page.reload();
  await rail.click({ button: 'right' });
  await sheet.getByRole('button', { name: 'Remove Browser' }).click();
  await sheet.getByText('Save').click();
  await expect(rail.locator('[data-view="home"]')).toBeVisible();
});

test('reset clears even temporarily unavailable desktop shortcuts', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('spark-outpost.navigation.pins', '["browser","docs"]'),
  );
  await page.reload();
  const rail = page.locator('.rail');
  await expect(rail.locator('[data-view="docs"]')).toBeVisible();
  await rail.click({ button: 'right' });
  const editor = page.getByRole('dialog', { name: 'Customize navigation' });
  await editor.getByText('Reset').click();
  await editor.getByText('Save').click();
  await expect(rail.locator('[data-view="sparks"]')).toBeVisible();
  await withDesktopBrowser(page);
  await page.reload();
  await expect(rail.locator('[data-view="phone"]')).toBeVisible();
  await expect(rail.locator('[data-view="browser"]')).toHaveCount(0);
});

test('a phone choice replaces the old hidden shortcut', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const key = 'spark-outpost.navigation.pins.phone';
  await page.evaluate((key) => localStorage.setItem(key, '["map"]'), key);
  await page.reload();
  const rail = page.locator('.rail');
  await rail.getByRole('button', { name: 'More' }).click();
  const sheet = page.locator('.rail-sheet');
  await sheet.getByText('Customize navigation').click();
  await sheet.getByRole('button', { name: /^Sparks/ }).click();
  await sheet.getByText('Save').click();
  await page.reload();
  await expect(rail.locator('[data-view="sparks"]')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe('["sparks"]');
});

test('the phone dock stays tappable below Sparks and Remote', async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await page.goto('/');
    const rail = page.locator('.rail');
    for (const label of ['Remote', 'Sparks']) {
      const button = rail.getByRole('button', { name: label, exact: true });
      await button.tap();
      await expect(button).toHaveAttribute('aria-current', 'page');
      await expect(
        page.getByRole('main', { name: label === 'Remote' ? 'Remote control' : label }),
      ).toBeVisible();
      await rail.getByRole('button', { name: 'Camps' }).tap();
      await expect(page.locator('nav.side')).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: 'Close sidebar' }).tap();
    }
  } finally {
    await page.close();
  }
});
