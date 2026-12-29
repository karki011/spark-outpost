import { expect, test, type Page } from '@playwright/test';
import type { RemoteSession } from '../../packages/contracts/src/remote.ts';
import { seedAnalytics } from './analytics-seed.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import {
  DESKTOP,
  expectInsideViewport,
  expectNoSidewaysScroll,
  isPhone,
  mainNav,
  navButton,
  openSettings,
  openTouch,
  PHONE,
  PHONE_WIDE,
  shot,
  sizeName,
  smallTapTargets,
  smallTextInputs,
  TABLET,
  TOUCH_SIZES,
  widerThanItsBox,
} from './responsive-kit.ts';
import { seedChats } from './sidebar-seed.ts';
import { closeChatMenu, headerPaneItem, openChatMenu } from './header-menu.ts';
import { openSidebar, openCommands, openDestination } from './command-menu.ts';
import { newChatBox } from './home-kit.ts';

test.describe.configure({ timeout: 120_000 });

const PRIMARY = ['Home', 'Camps', 'Analytics', 'Tickets', 'Docs'];
const UNDER_MORE = ['Sparks', 'Remote control'];
const RAIL = ['Home', 'Camps', 'Tickets'];
const RAIL_MENU = ['Sparks', 'Map', 'Analytics', 'Docs', 'Remote control'];
const PAGE_NAME: Record<string, string> = { Map: 'Camp map' };
const SECTIONS = [
  'General',
  'Assistant',
  'Chats',
  'AI providers',
  'Camps',
  'Integrations',
  'MCP servers',
  'Hosted Spark',
  'Privacy & security',
  'About',
];

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
  await seedChats([
    { title: 'Add CSV export to invoices', run: { status: 'succeeded' } },
    { title: 'Fix the login redirect loop', run: { status: 'succeeded' }, minutesAgo: 90 },
  ]);
  const spark = await page.request.post('/api/teammates', {
    data: { name: 'Pip', role: 'Reviewer' },
  });
  expect(spark.status()).toBe(201);
});

async function asRemote(
  page: Page,
  switches: Partial<RemoteSession['switches']> = {},
  host: RemoteSession['host'] = 'mac',
  kind: 'browser' | 'spark' = 'browser',
): Promise<void> {
  await page.route('**/api/remote/session', async (route) => {
    const response = await route.fetch();
    const session = (await response.json()) as RemoteSession;
    await route.fulfill({
      response,
      json: {
        ...session,
        remote: true,
        device: { id: '00000000-0000-4000-8000-000000000001', name: 'Maya’s iPhone', kind },
        address: 'https://mac.tail.test',
        switches: { ...session.switches, ...switches },
        host,
      } satisfies RemoteSession,
    });
  });
}

for (const size of TOUCH_SIZES) {
  const phone = isPhone(size);

  test(`every destination is reachable at ${sizeName(size)}`, async ({ browser }) => {
    const page = await openTouch(browser, size, 'home');
    expect(await widerThanItsBox(page.locator('.home'))).toEqual([]);
    for (const name of phone ? [...PRIMARY, ...UNDER_MORE] : [...RAIL, ...RAIL_MENU]) {
      const commands = await openCommands(page);
      await expectInsideViewport(page, commands);
      if (phone)
        await expect(commands.getByRole('button', { name: 'Map', exact: true })).toHaveCount(0);
      const item = commands.getByRole('button', { name, exact: true }).last();
      await item.scrollIntoViewIfNeeded();
      await expectInsideViewport(page, item);
      await item.click();
      await expect(commands).toHaveCount(0);
      if (name === 'Camps')
        await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
      else if (name === 'Home') await expect(page.locator('.home')).toBeVisible();
      else if (name === 'Tickets' || name === 'Analytics')
        await expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
      else await expect(page.getByRole('main', { name: PAGE_NAME[name] ?? name })).toBeVisible();
      await shot(page, name.toLowerCase());
      const reopened = await openCommands(page);
      const current = reopened.getByRole('button', { name, exact: true }).last();
      await expect(current).toHaveAttribute('aria-current', 'page');
      await current.scrollIntoViewIfNeeded();
      await expectInsideViewport(page, current);
      await page.keyboard.press('Escape');
    }
    await expectNoSidewaysScroll(page);
    await shot(page, 'phone-page');

    const dialog = await openSettings(page, phone);
    await expectInsideViewport(page, dialog);
    await page.close();
  });

  test(`every Settings section is reachable at ${sizeName(size)}`, async ({ browser }) => {
    const page = await openTouch(browser, size, 'home');
    await openSettings(page, phone);
    const tabs = page.getByRole('tablist', { name: 'Settings sections' });
    const picker = page.getByRole('button', { name: 'Settings sections' });
    for (const name of SECTIONS) {
      if (phone) await picker.click();
      const tab = tabs.getByRole('tab', { name: new RegExp(`^${name}( \\d+)?$`) });
      await tab.scrollIntoViewIfNeeded();
      await expectInsideViewport(page, tab);
      await tab.click();
      await expect(page.locator('#set-title')).toContainText(name);
      if (phone) await expect(tabs).toBeHidden();
      await expectNoSidewaysScroll(page);
    }
    if (phone) await picker.click();
    await tabs.getByRole('tab', { name: 'General' }).click();
    await expect(page.locator('.set-body .seg').first()).toBeVisible();
    expect(await smallTextInputs(page)).toEqual([]);
    const body = page.locator('.set-body');
    expect(await body.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
      0,
    );
    await shot(page, 'settings-spark');
    await page.close();
  });

  test(`menus stay inside the screen at ${sizeName(size)}`, async ({ browser }) => {
    await seedAnalytics(14);
    const page = await openTouch(browser, size, 'home');
    await page.getByRole('button', { name: /Hand a job to a Spark/ }).click();
    const sparkMenu = page.getByRole('menu', { name: 'Hand a job to a Spark' });
    await expect(sparkMenu.getByRole('menuitemradio', { name: 'Pip' })).toBeVisible();
    await expectInsideViewport(page, sparkMenu);
    await shot(page, 'home-spark-picker');
    await page.keyboard.press('Escape');

    await newChatBox(page);
    await page.getByRole('button', { name: /^Talk to/ }).click();
    await expectInsideViewport(page, page.getByRole('menu', { name: 'Talk to' }));
    await shot(page, 'home-talk-to-menu');
    await page.keyboard.press('Escape');

    await openDestination(page, 'Analytics');
    await page.getByText('Custom', { exact: true }).click();
    const calendar = page.getByRole('dialog', { name: 'Choose a custom date range' });
    await expectInsideViewport(page, calendar);
    await expectInsideViewport(page, calendar.getByRole('button', { name: 'Cancel' }));
    await shot(page, 'analytics-custom-range');
    await page.keyboard.press('Escape');

    await openDestination(page, 'Camps');
    if (phone) {
      await page.getByRole('button', { name: 'Chat actions' }).click();
      const menu = page.locator('.head-menu-pop');
      await expectInsideViewport(page, menu);
      await expect(menu.getByRole('menuitem', { name: 'Theme' })).toBeVisible();
      await shot(page, 'chat-actions-menu');
    } else {
      await page.getByRole('button', { name: 'Theme' }).click();
      await expectInsideViewport(page, page.getByRole('menu', { name: 'Theme' }));
      await shot(page, 'chat-theme-menu');
    }
    await page.close();
  });
}

test('shared controls are finger-sized and inputs do not zoom on touch', async ({ browser }) => {
  for (const size of [PHONE, TABLET]) {
    const page = await openTouch(browser, size, 'chats');
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
    expect(await smallTapTargets(page)).toEqual([]);
    expect(await smallTextInputs(page)).toEqual([]);
    const show = page.getByRole('button', { name: /^(Open|Show) sidebar/ });
    if (isPhone(size) || (await show.isVisible())) await show.click();
    await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
    expect(await smallTapTargets(page)).toEqual([]);
    expect(await smallTextInputs(page)).toEqual([]);
    await page.close();
  }
});

test('a paired phone hides what only works on the Mac', async ({ browser }) => {
  const page = await openTouch(browser, PHONE, 'chats');
  await openChatMenu(page);
  await expect(headerPaneItem(page, 'Terminal')).toBeVisible();
  await page.close();

  const phone = await openTouch(browser, PHONE, 'chats', (opened) =>
    asRemote(opened, { reset: false }),
  );
  await expect(phone.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await openChatMenu(phone);
  await expect(headerPaneItem(phone, 'Terminal')).toHaveCount(0);
  await expect(headerPaneItem(phone, 'Browser')).toHaveCount(0);
  await closeChatMenu(phone);
  await expect(phone.getByRole('button', { name: /Terminal|Browser/ })).toHaveCount(0);

  await openSettings(phone, true);
  await phone.getByRole('button', { name: 'Settings sections' }).click();
  const tabs = phone.getByRole('tablist', { name: 'Settings sections' });
  await tabs.getByRole('tab', { name: 'About' }).click();
  await expect(phone.getByRole('heading', { level: 4, name: 'Help' })).toBeVisible();
  await expect(phone.getByRole('heading', { name: 'Updates' })).toHaveCount(0);
  await expect(phone.getByRole('region', { name: 'Full Disk Access' })).toHaveCount(0);
  await expect(phone.getByRole('button', { name: 'Export diagnostics' })).toHaveCount(0);
  await phone.getByRole('heading', { level: 4, name: 'Reset' }).scrollIntoViewIfNeeded();
  await expect(phone.getByRole('note')).toHaveText('Turned off for remote control on your Mac');
  await shot(phone, 'remote-settings-reset-off');
  await phone.keyboard.press('Escape');

  await openDestination(phone, 'Remote control');
  await expect(phone.getByRole('heading', { name: 'Connected to your Mac' })).toBeVisible();
  await expect(phone.getByText('Maya’s iPhone')).toBeVisible();
  await expect(phone.getByText('https://mac.tail.test')).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Pair a device' })).toHaveCount(0);
  await expect(phone.getByRole('switch')).toHaveAccessibleName('Notify this device');
  await expect(phone.getByText(/Change these on your Mac/)).toBeVisible();
  await shot(phone, 'remote-phone-page');
  await phone.close();
});

test('a phone paired to a Windows PC names the PC', async ({ browser }) => {
  const phone = await openTouch(browser, PHONE, 'chats', (opened) =>
    asRemote(opened, {}, 'windows'),
  );
  await openDestination(phone, 'Remote control');
  await expect(phone.getByRole('heading', { name: 'Connected to your PC' })).toBeVisible();
  await expect(phone.getByText(/Change these on your PC/)).toBeVisible();
  await expect(phone.getByText(/your Mac/)).toHaveCount(0);
  await phone.close();
});

async function forgetSavedComputers(): Promise<void> {
  const db = openTestDb();
  try {
    await db.query('TRUNCATE remote_sparks');
  } finally {
    await db.end();
  }
}

test.afterEach(forgetSavedComputers);

test('a paired device moves between computers by links, behind its switch', async ({
  browser,
  page,
}) => {
  await forgetSavedComputers();
  const saved = await page.request.post('/api/remote-sparks', {
    data: { address: 'https://studio.tail1234.ts.net', name: 'Studio' },
  });
  expect(saved.status()).toBe(201);
  const studio = 'https://studio.tail1234.ts.net/';

  const phone = await openTouch(browser, PHONE, 'chats', (opened) =>
    asRemote(opened, { otherComputers: true }),
  );
  await phone.locator('.rail [aria-label="More"]').click();
  await phone.locator('.rail-sheet .nav-user').click();
  await phone.locator('.rs-switch').click();
  const group = phone.getByRole('menu', { name: 'Computers' });
  await expectInsideViewport(phone, group);
  const own = group.getByRole('menuitemradio');
  await expect(own).toBeVisible();
  await expect(own).toHaveAccessibleName(
    (await phone.locator('.rs-switch').getAttribute('aria-label')) ?? 'This computer',
  );
  const link = group.getByRole('menuitem', { name: /Studio/ });
  await expect(link).toHaveAttribute('href', studio);
  await expect(link).not.toContainText('Not paired yet');
  await expectInsideViewport(phone, link);
  await expect.poll(async () => (await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(group.getByRole('menuitemradio')).toHaveAttribute('aria-checked', 'true');
  await expectNoSidewaysScroll(phone);
  await shot(phone, 'remote-computers-more');
  await phone.close();

  const tablet = await openTouch(browser, TABLET, 'chats', (opened) =>
    asRemote(opened, { otherComputers: true }),
  );
  await tablet.locator('.rail .nav-user').click();
  await tablet.locator('.rs-switch').click();
  const menu = tablet.getByRole('menu', { name: 'Computers' });
  await expectInsideViewport(tablet, menu);
  await expect(menu.getByRole('menuitemradio')).toHaveAttribute('aria-checked', 'true');
  const item = menu.getByRole('menuitem', { name: /Studio/ });
  await expect(item).toHaveAttribute('href', studio);
  await expect.poll(async () => (await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(menu.getByRole('menuitem')).toHaveCount(1);
  await tablet.keyboard.press('ArrowDown');
  await expect(item).toBeFocused();
  await shot(tablet, 'remote-computers-menu');
  await tablet.close();

  const off = await openTouch(browser, PHONE, 'chats', (opened) => asRemote(opened));
  await off.locator('.rail [aria-label="More"]').click();
  await off.locator('.rail-sheet .nav-user').click();
  const offProfile = off.getByRole('dialog', { name: 'Profile' });
  await expect(offProfile).toBeVisible();
  await expect(offProfile.locator('.rs-switch')).toHaveCount(0);
  await off.keyboard.press('Escape');
  await expect(
    (await openCommands(off)).getByRole('button', { name: 'Remote control', exact: true }),
  ).toBeVisible();
  await off.close();

  const other = await openTouch(browser, TABLET, 'chats', (opened) =>
    asRemote(opened, { otherComputers: true }, 'mac', 'spark'),
  );
  await openSidebar(other);
  await expect(navButton(other, 'New chat')).toBeVisible();
  await other.locator('.rail .nav-user').click();
  const otherProfile = other.getByRole('dialog', { name: 'Profile' });
  await expect(otherProfile).toBeVisible();
  await expect(otherProfile.locator('.rs-switch')).toHaveCount(0);
  await other.close();
});

test('phone landscape with a mouse-sized window keeps the desktop shell', async ({ page }) => {
  await page.setViewportSize(PHONE_WIDE);
  await page.goto('/');
  await openSidebar(page);
  await expect(navButton(page, 'Search & commands')).toHaveAttribute('aria-haspopup', 'dialog');
  await expectNoSidewaysScroll(page);
});

test('the desktop sidebar prioritizes starting, searching and monitoring chats', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  await expect(
    mainNav(page)
      .locator('.side-actions')
      .getByRole('button', { name: /^Search & commands/ }),
  ).toBeVisible();
  await expect(mainNav(page).locator('.workspace-action')).toHaveText([
    /^Start chat in…/,
    /^Lookout/,
    /^History/,
  ]);
  await shot(page, 'sidebar');
});

test('the web app manifest and phone icons are served', async ({ page }) => {
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const body = (await manifest.json()) as {
    name: string;
    display: string;
    icons: { src: string }[];
  };
  expect(body.name).toBe('Spark Outpost');
  expect(body.display).toBe('standalone');
  for (const icon of [...body.icons.map((entry) => entry.src), '/apple-touch-icon.png']) {
    const response = await page.request.get(icon);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
  }
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(2);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    'content',
    /viewport-fit=cover.*interactive-widget=resizes-content/,
  );
});
