import { animationsSettled } from './settle.ts';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

function focusInside(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const panel = document.querySelector('.set-panel');
    return panel !== null && panel.contains(document.activeElement);
  });
}

test('Tab and Shift+Tab stay inside the Settings sheet', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  const dialog = page.getByRole('dialog', { name: 'General' });
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole('button', { name: 'Close settings' });
  await expect(close).toBeFocused();

  const stops = await dialog.evaluate(
    (panel) =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => element.getClientRects().length > 0).length,
  );
  for (let step = 0; step < stops + 3; step += 1) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page)).toBe(true);
  }

  await dialog.getByLabel('Search settings').focus();
  for (let step = 0; step < stops + 3; step += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInside(page)).toBe(true);
  }

  await close.focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a settings link opens the sheet on that section and closing it leaves the link', async ({
  page,
}) => {
  await page.goto('/#/settings/notifications');
  const dialog = page.getByRole('dialog', { name: 'Notifications' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/#\/settings/);

  await page.evaluate(() => {
    window.location.hash = '#/settings/chats';
  });
  await expect(page.getByRole('dialog', { name: 'Chats & autonomy' })).toBeVisible();
});

test('clicking the backdrop dismisses Settings and leaves Spark open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await clickSettings(page);
  const dialog = page.getByRole('dialog', { name: 'General' });
  await expect(dialog).toBeVisible();
  for (const [from, to] of [
    [720, 8],
    [8, 720],
  ] as const) {
    await page.mouse.move(from, 400);
    await page.mouse.down();
    await page.mouse.move(to, 400, { steps: 5 });
    await page.mouse.up();
    await animationsSettled(page);
    await expect(dialog).toBeVisible();
  }
  await page.locator('.set').click({ position: { x: 8, y: 8 } });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
});
