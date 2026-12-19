import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { openChats } from './navigation.ts';

for (const width of [1440, 390, 320]) {
  test.describe(() => {
    test.use({ hasTouch: width < 760 });
    test('linked tickets keep the chat title readable at ' + width, async ({ page }) => {
      await resetTestDatabase({ onboarded: true });
      await page.setViewportSize({ width, height: 820 });
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      const rootPath = test.info().outputPath('feature-web-apps');
      mkdirSync(rootPath, { recursive: true });
      const project = await page.request.post('/api/projects', { data: { rootPath } });
      expect(project.ok()).toBe(true);
      const [id] = await seedChats([
        {
          projectIds: [(await project.json()).id],
          title: 'Review signal processor',
          message: 'Please check the linked tickets.',
          run: { status: 'succeeded' },
        },
      ]);
      const all = [
        'Review signal processor wording',
        'Update the summary on the reports page',
        'Verify long labels on narrow screens',
      ].map((title, i) => ({
        source: 'jira',
        key: 'CP-53' + (640 + i),
        title,
        url: 'https://example.org/tickets/' + i,
        status: 'in_progress',
        statusName: 'In progress',
      }));
      let linked = all;
      await page.route('**/conversations/' + id + '/tickets**', async (route) => {
        if (route.request().method() === 'POST') {
          const key = route.request().postDataJSON().key;
          linked = route.request().url().endsWith('/unlink')
            ? linked.filter((ticket) => ticket.key !== key)
            : all;
        }
        await route.fulfill({ json: { linked, suggested: [], mentioned: [] } });
      });
      await openChats(page);
      const count = page.getByRole('button', { name: '3 linked tickets' });
      await expect(count).toBeVisible();
      const head = page.locator('header.chat-head');
      await expect(head).not.toContainText('feature-web-apps');
      const title = head.locator('.chat-title');
      await expect(title).toBeVisible();
      const bounds = (await title.boundingBox())!;
      expect(bounds.width).toBeGreaterThan(60);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual((await count.boundingBox())!.x + 1);
      expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const shots = process.env.SPARK_NAV_SHOTS;
      if (shots)
        await page.screenshot({
          path: shots + '/repo-' + width + '.png',
          clip: { x: 0, y: 0, width, height: 215 },
        });
      if (shots) await head.screenshot({ path: shots + '/tickets-header-' + width + '.png' });
      await count.click();
      const list = page.getByRole('dialog', { name: 'Linked tickets' });
      await expect(list.locator('.chat-ticket-key')).toHaveText(all.map((t) => t.key));
      await expect(list).toBeInViewport({ ratio: 1 });
      if (shots)
        await page.screenshot({
          path: shots + '/linked-' + width + '.png',
          clip: { x: 0, y: 0, width, height: 430 },
        });
      await page.keyboard.press('Escape');
      await expect(count).toBeFocused();
      await count.click();
      await list.getByRole('button', { name: 'Unlink CP-53641 from this chat' }).click();
      await expect(page.getByRole('button', { name: '2 linked tickets' })).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await count.click();
      await list.getByRole('button', { name: 'Unlink CP-53640 from this chat' }).click();
      await page.getByRole('button', { name: '2 linked tickets' }).click();
      await list.getByRole('button', { name: 'Unlink CP-53642 from this chat' }).click();
      if (width < 760) {
        await page.getByRole('button', { name: '1 linked ticket' }).click();
        await list.getByRole('button', { name: /^CP-53641/ }).click();
      } else {
        await head.getByRole('button', { name: /^CP-53641/ }).click();
      }
      await expect(page.getByRole('main', { name: 'Tickets' })).toBeVisible();
      await expect(list).toBeHidden();
    });
  });
}
