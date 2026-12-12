import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { calls, withDesktopBrowser } from './desktop-browser.ts';
import { toggleHeaderPane } from './header-menu.ts';
import { openChats } from './navigation.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

async function visit(page: Page, url: string, title: string) {
  const status = await page.evaluate(
    async (event) =>
      (
        await fetch('/api/browser-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(event),
        })
      ).status,
    { kind: 'visit', profile: 'work', url, title },
  );
  expect(status).toBe(204);
}

async function openPane(page: Page) {
  await withDesktopBrowser(page);
  await openChats(page);
  for (let index = 1; index <= 8; index += 1) {
    await visit(page, `https://example.com/page-${index}`, `Example page ${index}`);
  }
  await page.getByRole('button', { name: 'New thread' }).first().click();
  await toggleHeaderPane(page, 'Browser');
  const pane = page.getByRole('region', { name: 'Browser' });
  await expect(pane).toBeVisible();
  return pane;
}

test('address suggestions work from the keyboard', async ({ page }) => {
  const pane = await openPane(page);
  const address = pane.getByRole('combobox', { name: 'Address' });
  const list = pane.getByRole('listbox', { name: 'Suggestions' });
  const options = list.getByRole('option');

  await address.fill('example');
  await expect(options).toHaveCount(7);
  await expect(options.last()).toContainText('Search DuckDuckGo');
  await expect(pane.locator('.bp-suggest-keys')).toContainText('choose');
  await expect(address).toHaveAttribute('aria-expanded', 'true');

  await address.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  const first = (await options.first().locator('.bp-suggest-url').textContent()) ?? '';
  expect(first).toMatch(/^https:\/\/example\.com\/page-\d$/);
  await expect(address).toHaveValue(first);

  await address.press('PageDown');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await expect(address).toHaveValue('example');
  await address.press('PageUp');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');

  await address.press('Escape');
  await expect(list).toBeHidden();
  await expect(address).toHaveValue('example');
  await expect(address).toBeFocused();

  await address.press('Escape');
  await expect(address).toHaveValue('');
  await expect(address).toBeFocused();

  await address.press('Escape');
  await expect(address).not.toBeFocused();

  await address.fill('example');
  await expect(options).toHaveCount(7);
  await address.press('ArrowDown');
  await address.press('Enter');
  expect((await calls(page, 'command')).at(-1)).toMatchObject({
    command: { command: 'navigate', url: first },
  });
});
