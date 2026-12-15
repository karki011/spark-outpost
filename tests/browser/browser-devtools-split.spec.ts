import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEVTOOLS_GAP, dockDevtools } from '../../packages/contracts/src/devtools-split.ts';
import { resetTestDatabase } from './database.ts';
import { calls, withDesktopBrowser } from './desktop-browser.ts';
import { toggleHeaderPane } from './header-menu.ts';
import { openChats } from './navigation.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

type Push = (id: string, tabs: unknown[], extra?: Record<string, unknown>) => void;

async function openPane(page: Page, split: number, devtools = true): Promise<Locator> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await withDesktopBrowser(page);
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await toggleHeaderPane(page, 'Browser');
  const pane = page.getByRole('region', { name: 'Browser' });
  await expect(pane).toBeVisible();
  const started = (await calls(page, 'start')) as { chatId: string }[];
  await page.evaluate(
    ([chat, share, open]) => {
      (window as unknown as { browserPush: Push }).browserPush(
        chat as string,
        [{ title: 'Site', url: 'http://localhost:5173/', active: true, devtools: open }],
        { devtoolsSplit: share },
      );
    },
    [started[0]!.chatId, split, devtools] as const,
  );
  await expect(pane.getByRole('tab', { name: 'Site', exact: true })).toBeVisible();
  return pane;
}

const handleOf = (page: Page) => page.getByRole('separator', { name: 'Developer tools height' });

const sentShares = async (page: Page) =>
  ((await calls(page, 'command')) as { command: { command: string; share?: number } }[])
    .filter((call) => call.command.command === 'devtools_split')
    .map((call) => call.command.share);

test('the separator shows only while developer tools are open', async ({ page }) => {
  await openPane(page, 0.45, false);
  await expect(handleOf(page)).toHaveCount(0);
});

test('the separator sits on the gap under the page and reports its share', async ({ page }) => {
  await openPane(page, 0.45);
  const handle = handleOf(page);
  await expect(handle).toHaveAttribute('aria-valuenow', '45');
  await expect(handle).toHaveAttribute('aria-valuemin', '10');
  await expect(handle).toHaveAttribute('aria-valuemax', '90');
  await expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
  const view = page.locator('#bp-view');
  const [box, viewBox] = [(await handle.boundingBox())!, (await view.boundingBox())!];
  expect(Math.round(box.height)).toBe(DEVTOOLS_GAP);
  const room = { x: 0, y: 0, width: 0, height: Math.round(viewBox.height) };
  const gap = Math.abs(box.y - viewBox.y - dockDevtools(room, 0.45).page.height);
  expect(gap).toBeLessThanOrEqual(1);
});

test('arrow keys step from the share last sent, once each', async ({ page }) => {
  await openPane(page, 0.45);
  const handle = handleOf(page);
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => sentShares(page)).toEqual([0.47]);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(() => sentShares(page)).toEqual([0.47, 0.57]);
  await page.keyboard.press('End');
  await expect.poll(() => sentShares(page)).toEqual([0.47, 0.57, 0.9]);
  await page.keyboard.press('Home');
  await expect.poll(() => sentShares(page)).toEqual([0.47, 0.57, 0.9, 0.1]);
  await page.keyboard.press('Enter');
  await expect.poll(() => sentShares(page)).toEqual([0.47, 0.57, 0.9, 0.1, 0.45]);
});

test('the keyboard never sends a share past the limits', async ({ page }) => {
  await openPane(page, 0.9);
  const handle = handleOf(page);
  await handle.focus();
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(() => sentShares(page)).toEqual([0.9]);
});
