import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { openSidebar } from './command-menu.ts';
import { mainNav, openTouch, PHONE, PHONE_WIDE, shot, sizeName } from './responsive-kit.ts';

async function swipe(page: Page, dx: number, dy = 0) {
  await page.evaluate(
    ({ dx, dy }) => {
      const target = document.querySelector('nav.side')!;
      const start = new Touch({ identifier: 1, target, clientX: 180, clientY: 100 });
      const end = new Touch({ identifier: 1, target, clientX: 180 + dx, clientY: 100 + dy });
      target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start] }));
      target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [end] }));
    },
    { dx, dy },
  );
}

for (const size of [{ width: 320, height: 590 }, PHONE, { width: 430, height: 932 }, PHONE_WIDE]) {
  test(
    'Camps fills the phone and preserves the draft at ' + sizeName(size),
    async ({ browser }) => {
      await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
      await seedChats([
        { title: 'Review provider handoff', run: { status: 'succeeded' } },
        { title: 'Test mobile navigation', run: { status: 'succeeded' }, minutesAgo: 90 },
      ]);
      const page = await openTouch(browser, size, 'chats');
      const input = page.getByRole('textbox', { name: 'Message' });
      await input.fill('Check this after lunch');
      const side = await openSidebar(page);
      await expect(side.getByText('Test mobile navigation', { exact: true })).toBeVisible();
      await expect.poll(() => side.boundingBox()).toEqual({ x: 0, y: 0, ...size });
      expect((await side.locator('.side-in').boundingBox())?.width).toBe(size.width);
      await shot(page, 'camps-drawer');
      await swipe(page, -80, 160);
      await side.getByRole('button', { name: 'Close sidebar' }).tap();
      await expect(mainNav(page)).toHaveCount(0);
      await expect(input).toHaveValue('Check this after lunch');
      await openSidebar(page);
      await side.getByRole('button', { name: 'Close sidebar' }).press('Escape');
      await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeFocused();
      await openSidebar(page);
      await swipe(page, -110);
      await expect(mainNav(page)).toHaveCount(0);
      await openSidebar(page);
      await side.getByText('Test mobile navigation', { exact: true }).tap();
      await expect(mainNav(page)).toHaveCount(0);
      await expect(page.locator('.chat-title')).toHaveText('Test mobile navigation');
      await page.context().close();
    },
  );
}
