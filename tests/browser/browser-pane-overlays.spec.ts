import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { calls, withDesktopBrowser } from './desktop-browser.ts';
import { toggleHeaderPane } from './header-menu.ts';
import { openChats } from './navigation.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

const PLACEMENT_SETTLE_MS = 500;

async function openPane(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  await toggleHeaderPane(page, 'Browser');
  await expect(page.getByRole('region', { name: 'Browser' })).toBeVisible();
  await expect.poll(() => covered(page)).toBe(false);
  await page.waitForTimeout(PLACEMENT_SETTLE_MS);
}

async function covered(page: Page): Promise<boolean | undefined> {
  return ((await calls(page, 'place')) as { covered: boolean }[]).at(-1)?.covered;
}

test('a popover that opens with no click or key release covers the page', async ({ page }) => {
  await withDesktopBrowser(page);
  await openPane(page);

  await page.evaluate(() => {
    const view = document.getElementById('bp-view')!.getBoundingClientRect();
    const popover = document.createElement('div');
    popover.id = 'test-popover';
    popover.style.cssText = `position:fixed;z-index:999;width:120px;height:60px;left:${view.left - 100}px;top:${view.top + view.height * 0.3}px`;
    document.body.append(popover);
  });
  await expect.poll(() => covered(page)).toBe(true);

  await page.evaluate(() => document.getElementById('test-popover')!.remove());
  await expect.poll(() => covered(page)).toBe(false);
  await page.waitForTimeout(PLACEMENT_SETTLE_MS);
});

test('a menu that stops being hidden covers the page', async ({ page }) => {
  await withDesktopBrowser(page);
  await openPane(page);

  await page.evaluate(() => {
    const view = document.getElementById('bp-view')!.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.id = 'test-menu';
    menu.hidden = true;
    menu.style.cssText = `position:fixed;z-index:999;width:80px;height:40px;left:${view.left + view.width * 0.3}px;top:${view.top - 20}px`;
    document.body.append(menu);
  });
  await expect.poll(() => covered(page)).toBe(false);
  await page.evaluate(() => {
    document.getElementById('test-menu')!.hidden = false;
  });
  await expect.poll(() => covered(page)).toBe(true);
});
