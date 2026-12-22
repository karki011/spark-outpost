import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openBrowserView, pushView, viewCommands } from './browser-view-support.ts';
import { openCommands, openDestination } from './command-menu.ts';
import { calls, withDesktopBrowser } from './desktop-browser.ts';
import { toggleHeaderPane } from './header-menu.ts';
import { seedChats } from './sidebar-seed.ts';
import { animationsSettled } from './settle.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

test('the web app and paired devices have no Browser view', async ({ page }) => {
  await page.goto('/');
  const menu = await openCommands(page);
  await expect(menu.getByRole('button', { name: 'Camps' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Browser' })).toHaveCount(0);
});

test('the Browser view opens in Personal, which agents cannot reach', async ({ page }) => {
  const side = await openBrowserView(page);
  const profiles = side.getByRole('radiogroup', { name: 'Browser profile' });
  await expect(profiles.getByRole('radio', { name: 'Personal' })).toBeChecked();
  await expect(side.getByText('Agents can’t open or read these tabs')).toBeVisible();
  const started = async () => [...new Set(await calls(page, 'view-start'))];
  await expect.poll(started).toEqual(['personal']);
  await expect
    .poll(async () => ((await calls(page, 'view-place')) as { profile: string }[]).at(-1))
    .toMatchObject({ profile: 'personal', covered: false });
  await expect(page.locator('.cmp')).toHaveCount(0);
  const page_ = page.getByRole('main', { name: 'New tab' });
  await expect(page_.getByText('Personal', { exact: true })).toHaveCount(0);
  await page_.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(side).toBeHidden();
  await expect(page_.getByText('Personal', { exact: true })).toBeVisible();
  await page_.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(side).toBeVisible();

  await profiles.getByRole('radio', { name: 'Personal' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(profiles.getByRole('radio', { name: 'Work' })).toBeChecked();
  await expect(profiles.getByRole('radio', { name: 'Work' })).toBeFocused();
  await expect(side.getByText('Shared with every chat’s agent')).toBeVisible();
  await expect.poll(started).toEqual(['personal', 'work']);

  await page.reload();
  await expect(
    page.getByRole('radiogroup', { name: 'Browser profile' }).getByRole('radio', { name: 'Work' }),
  ).toBeChecked();
});

test('the address bar and tab list drive the chosen profile’s tabs', async ({ page }) => {
  const side = await openBrowserView(page);
  const address = page.getByRole('main').getByRole('combobox', { name: 'Address' });
  await expect(address).toBeFocused();
  await address.fill('example.com');
  await address.press('Enter');
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({
      profile: 'personal',
      command: { command: 'navigate', tabId: 'v1', url: 'example.com' },
    });

  await page.evaluate(() =>
    (window as unknown as { browserViewPush: (p: string, t: unknown[]) => void }).browserViewPush(
      'personal',
      [
        { title: 'Example Domain', url: 'https://example.com/', active: true, place: 'external' },
        { title: 'Docs', url: 'https://docs.example.com/', place: 'external' },
      ],
    ),
  );
  const tabs = side.getByRole('list', { name: 'Tabs' });
  const tab = (name: string) => tabs.getByRole('button', { name, exact: true });
  await expect(tabs.getByRole('listitem')).toHaveCount(2);
  await expect(tab('Example Domain')).toHaveAttribute('aria-current', 'page');
  await expect(tab('Docs')).not.toHaveAttribute('aria-current');
  await expect(
    page.getByRole('main', { name: 'Example Domain' }).getByRole('combobox', { name: 'Address' }),
  ).toHaveValue('example.com');

  await tab('Example Domain').focus();
  await page.keyboard.press('ArrowDown');
  await expect(tab('Docs')).toBeFocused();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'select', tabId: 'v2' } });

  await side.getByRole('button', { name: 'Close Docs' }).click();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'close', tabId: 'v2' } });

  await side.getByRole('button', { name: /New tab/ }).click();
  await expect(page.getByRole('dialog', { name: 'Open a new tab' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('page keys reach the profile that owns the focused page', async ({ page }) => {
  await openBrowserView(page);
  await page.evaluate(() => {
    const push = (window as unknown as { browserViewShortcut: (event: unknown) => void })
      .browserViewShortcut;
    push({ profile: 'work', shortcut: 'reopen_tab' });
    push({ profile: 'personal', shortcut: 'reopen_tab' });
  });
  await expect
    .poll(() => viewCommands(page))
    .toEqual([{ profile: 'personal', command: { command: 'reopen' } }]);
});

test('the Browser view passes an accessibility check', async ({ page }) => {
  await openBrowserView(page);
  await animationsSettled(page);
  const results = await new AxeBuilder({ page }).include('.bv').analyze();
  expect(results.violations).toEqual([]);
});

const DOCS = 'https://docs.example.com/';
const NEWS = 'https://news.example.com/';

test('favorites and pinned tabs sit above Today', async ({ page }) => {
  const side = await openBrowserView(page);
  await pushView(
    page,
    [
      { title: 'Docs', url: DOCS, active: true, pinned: true, place: 'external' },
      { title: 'News', url: NEWS, place: 'external' },
    ],
    [{ id: 'f1', url: 'https://mail.example.com/', title: 'Mail' }],
  );
  const pinned = side.getByRole('list', { name: 'Pinned tabs' });
  await expect(pinned.getByRole('button', { name: 'Docs', exact: true })).toBeVisible();
  await expect(
    side.getByRole('list', { name: 'Tabs' }).getByRole('button', { name: 'News', exact: true }),
  ).toBeVisible();

  await pinned.getByRole('button', { name: 'Unpin Docs' }).click();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'pin', tabId: 'v1', pinned: false } });

  const favorites = side.getByRole('list', { name: 'Favorites' });
  await favorites.getByRole('button', { name: 'Mail' }).click();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'open_favorite', id: 'f1' } });

  await favorites.getByRole('button', { name: 'Add this page to Favorites' }).click();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'add_favorite', tabId: 'v1' } });

  await pushView(
    page,
    [{ title: 'Docs', url: DOCS, active: true, place: 'external' }],
    [{ id: 'f2', url: DOCS, title: 'Docs' }],
  );
  await favorites.getByRole('button', { name: 'Remove this page from Favorites' }).click();
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toEqual({ profile: 'personal', command: { command: 'remove_favorite', id: 'f2' } });
});

test('a chat’s page tab opens in the Browser view’s Work profile', async ({ page }) => {
  const [chatId] = await seedChats([{ title: 'Status check' }]);
  await withDesktopBrowser(page);
  await page.goto('/');
  await openDestination(page, 'Camps');
  await page
    .getByRole('button', { name: /Status check/ })
    .first()
    .click();
  await toggleHeaderPane(page, 'Browser');
  await page.evaluate(
    (id) =>
      (window as unknown as { browserPush: (c: string, t: unknown[]) => void }).browserPush(id, [
        { title: 'Status', url: 'https://status.example.com/', active: true, place: 'external' },
      ]),
    chatId!,
  );
  await page.getByRole('button', { name: 'Open in Browser view (Work)' }).click();
  await expect.poll(() => calls(page, 'view-from-chat')).toEqual([{ chatId, tabId: 't1' }]);
  await expect(
    page.getByRole('radiogroup', { name: 'Browser profile' }).getByRole('radio', { name: 'Work' }),
  ).toBeChecked();
});

const ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('tabs and favorites show the site’s icon, per profile, and a letter without one', async ({
  page,
}) => {
  await withDesktopBrowser(page);
  const side = await openBrowserView(page);
  const icon = (profile: string, origin: string, value: string | null) =>
    page.evaluate(
      ([p, o, v]) =>
        (
          window as unknown as {
            browserViewIcon: (p: string, o: string, v: string | null) => void;
          }
        ).browserViewIcon(p!, o!, v),
      [profile, origin, value] as const,
    );
  await icon('work', 'https://example.com', ICON);
  await page.evaluate(() => {
    (
      window as unknown as { browserViewPush: (p: string, t: unknown[], f: unknown[]) => void }
    ).browserViewPush(
      'personal',
      [
        { title: 'Example Domain', url: 'https://example.com/', active: true },
        { title: 'Docs', url: 'https://docs.example.org/guide' },
      ],
      [{ id: 'f1', title: 'Example', url: 'https://example.com/' }],
    );
  });
  const row = side.getByRole('button', { name: 'Example Domain', exact: true });
  await expect(row.locator('.site-icon.tile')).toHaveText('E');
  await expect(side.locator('.site-icon img')).toHaveCount(0);

  await icon('personal', 'https://example.com', ICON);
  await expect(row.locator('.site-icon img')).toHaveAttribute('src', ICON);
  await expect(
    side.getByRole('button', { name: 'Example', exact: true }).locator('img'),
  ).toHaveAttribute('src', ICON);
  await expect(
    side.getByRole('button', { name: 'Docs', exact: true }).locator('.site-icon.tile'),
  ).toHaveText('D');

  await icon('personal', 'https://example.com', null);
  await expect(row.locator('.site-icon.tile')).toHaveText('E');
});

test('find in page and Copied URL work in the Browser view', async ({ page }) => {
  await withDesktopBrowser(page);
  await openBrowserView(page);
  await pushView(page, [{ title: 'Example Domain', url: 'https://example.com/', active: true }]);
  const main = page.getByRole('main', { name: 'Example Domain' });
  const shortcut = (name: string, text?: string) =>
    page.evaluate(
      (wanted) => {
        (
          window as unknown as { browserViewShortcut: (event: unknown) => void }
        ).browserViewShortcut({
          profile: 'personal',
          ...wanted,
        });
      },
      { shortcut: name, ...(text === undefined ? {} : { text }) },
    );

  await shortcut('find');
  const find = main.getByRole('search', { name: 'Find in page' });
  await find.getByRole('searchbox').fill('domain');
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toMatchObject({ profile: 'personal', command: { command: 'find', text: 'domain' } });
  await shortcut('find_previous');
  await expect
    .poll(async () => (await viewCommands(page)).at(-1))
    .toMatchObject({ command: { command: 'find', text: 'domain', forward: false, next: true } });
  await shortcut('find_selection', 'example');
  await expect(find.getByRole('searchbox')).toHaveValue('example');
  await find.getByRole('button', { name: 'Close find' }).click();
  await expect(find).toHaveCount(0);

  await shortcut('copy_url');
  await expect(main.getByRole('status').filter({ hasText: 'Copied URL' })).toBeVisible();
});
