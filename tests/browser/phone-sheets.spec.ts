import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { openCommands } from './command-menu.ts';
import { editedChat } from './edited-chat.ts';
import { chatRepo } from './project-chat-kit.ts';
import { resetTestDatabase } from './database.ts';
import { DESKTOP, PHONE, type Size } from './responsive-kit.ts';
import { seedChats } from './sidebar-seed.ts';
import { APP_ORIGIN } from './stub-config.ts';

const SHOTS = process.env.SPARK_SHOTS ?? '';

interface OpenOptions {
  size?: Size;
  touch?: boolean;
  view?: string;
  closeWatcher?: boolean;
  reducedMotion?: 'reduce' | 'no-preference';
  colorScheme?: 'light' | 'dark';
}

async function openApp(browser: Browser, options: OpenOptions = {}): Promise<Page> {
  const touch = options.touch ?? true;
  const context = await browser.newContext({
    baseURL: APP_ORIGIN,
    viewport: options.size ?? PHONE,
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: options.reducedMotion ?? 'reduce',
    colorScheme: options.colorScheme ?? 'light',
  });
  const page = await context.newPage();
  await page.addInitScript(
    ({ view, closeWatcher }) => {
      localStorage.setItem('spark-outpost.theme', 'system');
      localStorage.setItem('spark-outpost.view', view);
      if (!closeWatcher) delete (window as { CloseWatcher?: unknown }).CloseWatcher;
    },
    { view: options.view ?? 'sparks', closeWatcher: options.closeWatcher ?? false },
  );
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Workspace' }).waitFor();
  return page;
}

const backMark = (page: Page) =>
  page.evaluate(() => (window.history.state as { sparkBack?: string } | null)?.sparkBack ?? null);
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
const goBack = (page: Page) => page.evaluate(() => window.history.back());

async function openNewSpark(page: Page) {
  await page.locator('main.sparks').getByRole('button', { name: 'New Spark' }).click();
  const sheet = page.getByRole('dialog', { name: 'New Spark' });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function dragHeader(page: Page, distance: number, steps = 8) {
  const box = (await page.locator('.tm-sheet-h h2').boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const session = await page.context().newCDPSession(page);
  const touch = (type: string, points: Array<{ x: number; y: number }>) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: points } as never);
  await touch('touchStart', [{ x, y }]);
  for (let step = 1; step <= steps; step += 1) {
    await touch('touchMove', [{ x, y: y + Math.round((distance * step) / steps) }]);
    await page.waitForTimeout(40);
  }
  return {
    moveTo: (distance: number) => touch('touchMove', [{ x, y: y + distance }]),
    release: async () => {
      await page.waitForTimeout(150);
      await touch('touchEnd', []);
      await session.detach();
    },
  };
}

const sheetTop = (page: Page) =>
  page.locator('.tm-sheet').evaluate((node) => Math.round(node.getBoundingClientRect().top));

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
});

test('back closes a phone sheet and stays in the app', async ({ browser }) => {
  const page = await openApp(browser);
  const sheet = await openNewSpark(page);
  expect(await backMark(page)).toBe('guard');
  await goBack(page);
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  expect(page.url()).toBe(`${APP_ORIGIN}/`);
  expect(await backMark(page)).not.toBe('guard');

  const commands = await openCommands(page);
  await goBack(page);
  await expect(commands).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  await page.context().close();
});

test('closing a phone sheet by its button leaves history clean', async ({ browser }) => {
  const page = await openApp(browser);
  const before = await historyLength(page);
  for (let round = 0; round < 3; round += 1) {
    const sheet = await openNewSpark(page);
    await expect.poll(() => backMark(page)).toBe('guard');
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toBeHidden();
    await expect.poll(() => backMark(page)).not.toBe('guard');
  }
  expect(await historyLength(page)).toBe(before + 1);
  await expect(page.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  await page.context().close();
});

test('back closes the drawer, then leaves the chat for the list', async ({ browser }) => {
  await seedChats([{ title: 'Fix the login redirect loop', run: { status: 'succeeded' } }]);
  const page = await openApp(browser, { view: 'chats' });
  const list = page.getByRole('navigation', { name: 'Camps' });
  await expect(page.locator('.chat-title')).toHaveText('Fix the login redirect loop');
  await expect.poll(() => backMark(page)).toBe('guard');
  await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).tap();
  await expect(list).toBeVisible();
  await expect.poll(() => backMark(page)).toBe('guard');
  await goBack(page);
  await expect(list).toHaveCount(0);
  await expect(page.locator('.chat-title')).toBeVisible();
  await goBack(page);
  await expect(list).toBeVisible();
  expect(await backMark(page)).not.toBe('guard');
  await list.getByText('Fix the login redirect loop', { exact: true }).tap();
  await expect(list).toHaveCount(0);
  await expect.poll(() => backMark(page)).toBe('guard');
  await page.context().close();
});

async function openChatWithList(browser: Browser) {
  await seedChats([{ title: 'Fix the login redirect loop', run: { status: 'succeeded' } }]);
  const page = await openApp(browser, { view: 'chats' });
  const list = page.getByRole('navigation', { name: 'Camps' });
  await expect(page.locator('.chat-title')).toHaveText('Fix the login redirect loop');
  await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).tap();
  await expect(list).toBeVisible();
  return { page, list };
}

async function openSettingsByHash(page: Page) {
  await page.evaluate(() => {
    window.location.hash = '#/settings/spark';
  });
  const settings = page.getByRole('dialog', { name: 'General' });
  await expect(settings).toBeVisible();
  return settings;
}

test('a Settings hash route keeps the drawer, and back closes Settings once', async ({
  browser,
}) => {
  const { page, list } = await openChatWithList(browser);
  const settings = await openSettingsByHash(page);
  await goBack(page);
  await expect(settings).toBeHidden();
  await expect(list).toBeVisible();
  expect(page.url()).toBe(`${APP_ORIGIN}/`);
  await goBack(page);
  await expect(list).toHaveCount(0);
  await expect(page.locator('.chat-title')).toBeVisible();
  await page.context().close();
});

test('after Settings opens and closes over the drawer, back closes the drawer', async ({
  browser,
}) => {
  const { page, list } = await openChatWithList(browser);
  const settings = await openSettingsByHash(page);
  await settings.getByRole('button', { name: 'Close settings' }).tap();
  await expect(settings).toBeHidden();
  await expect(list).toBeVisible();
  await goBack(page);
  await expect(list).toHaveCount(0);
  await expect(page.locator('.chat-title')).toBeVisible();
  await goBack(page);
  await expect(list).toBeVisible();
  await goBack(page);
  await expect.poll(() => backMark(page)).not.toBe('guard');
  await expect(settings).toBeHidden();
  expect(page.url()).toBe(`${APP_ORIGIN}/`);
  await page.context().close();
});

test('Settings opened by its hash route and closed by its button stays closed on back', async ({
  browser,
}) => {
  const page = await openApp(browser);
  const settings = await openSettingsByHash(page);
  await expect.poll(() => backMark(page)).toBe('guard');
  await settings.getByRole('button', { name: 'Close settings' }).tap();
  await expect(settings).toBeHidden();
  await expect.poll(() => backMark(page)).toBe('base');
  expect(page.url()).toBe(`${APP_ORIGIN}/`);
  await goBack(page);
  await expect.poll(() => backMark(page)).toBeNull();
  await expect(settings).toBeHidden();
  expect(page.url()).toBe(`${APP_ORIGIN}/`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  await page.context().close();
});

test('back leaves a Work panel alone while its chat is off screen', async ({ browser, page }) => {
  const repo = chatRepo();
  await page.setViewportSize(DESKTOP);
  await editedChat(page, repo.root);
  await page.close();
  const phone = await openApp(browser, { view: 'chats' });
  const panel = phone.locator('#work-panel');
  const show = phone.getByRole('button', { name: 'Show work panel' });
  await show.tap();
  await expect(panel).toHaveClass(/\bon\b/);
  const settings = await openSettingsByHash(phone);
  await goBack(phone);
  await expect(settings).toBeHidden();
  await expect(panel).toHaveClass(/\bon\b/);
  await goBack(phone);
  await expect(panel).not.toHaveClass(/\bon\b/);
  await expect(phone.locator('.chat-title')).toBeVisible();

  await show.tap();
  await expect(panel).toHaveClass(/\bon\b/);
  await expect.poll(() => backMark(phone)).toBe('guard');
  const workspace = phone.getByRole('navigation', { name: 'Workspace' });
  await workspace.getByRole('button', { name: /^Sparks/ }).dispatchEvent('click');
  await expect(phone.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  await expect.poll(() => backMark(phone)).not.toBe('guard');
  await workspace.getByRole('button', { name: /^Camps/ }).dispatchEvent('click');
  await expect(panel).toHaveClass(/\bon\b/);
  await phone.context().close();
  repo.remove();
});

test('a close watcher closes the sheet without history entries', async ({ browser }) => {
  const page = await openApp(browser, { closeWatcher: true });
  const before = await historyLength(page);
  const sheet = await openNewSpark(page);
  expect(await historyLength(page)).toBe(before);
  expect(await backMark(page)).not.toBe('guard');
  await sheet.getByRole('button', { name: 'Close' }).tap();
  await expect(sheet).toBeHidden();
  expect(await historyLength(page)).toBe(before);
  await page.context().close();
});

test('a drag past the threshold dismisses a phone sheet and a short drag springs back', async ({
  browser,
}) => {
  const page = await openApp(browser, { reducedMotion: 'no-preference' });
  const sheet = await openNewSpark(page);
  await expect.poll(() => sheetTop(page)).toBe(Math.round(PHONE.height * 0.08));
  const rest = await sheetTop(page);

  const short = await dragHeader(page, 60);
  expect(await sheetTop(page)).toBe(rest + 60);
  await short.release();
  await expect.poll(() => sheetTop(page)).toBe(rest);
  await expect(sheet).toBeVisible();

  const reversed = await dragHeader(page, 320);
  expect(await sheetTop(page)).toBe(rest + 320);
  await reversed.moveTo(60);
  await reversed.release();
  await expect.poll(() => sheetTop(page)).toBe(rest);
  await expect(sheet).toBeVisible();

  await sheet.getByRole('textbox', { name: 'Name' }).fill('Pip');
  await sheet.getByRole('textbox', { name: 'Name' }).blur();
  const held = await dragHeader(page, 320);
  expect(await sheetTop(page)).toBeLessThan(rest + 80);
  await held.release();
  await expect.poll(() => sheetTop(page)).toBe(rest);
  await expect(sheet).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Name' }).fill('');

  const long = await dragHeader(page, 320);
  await long.release();
  await expect(sheet).toBeHidden();
  await expect.poll(() => backMark(page)).not.toBe('guard');
  await page.context().close();
});

test('with Reduce Motion a dragged sheet closes at once', async ({ browser }) => {
  const page = await openApp(browser);
  const sheet = await openNewSpark(page);
  const drag = await dragHeader(page, 320);
  await drag.release();
  await expect(sheet).toBeHidden();
  await page.context().close();
});

test('the desktop layout keeps its sheet and its history', async ({ browser }) => {
  const page = await openApp(browser, { size: DESKTOP, touch: false });
  const before = await historyLength(page);
  const sheet = await openNewSpark(page);
  expect(await historyLength(page)).toBe(before);
  expect(await backMark(page)).not.toBe('guard');
  const header = page.locator('.tm-sheet-h');
  expect(await header.evaluate((node) => getComputedStyle(node, '::before').content)).toBe('none');
  const top = await sheetTop(page);
  const box = (await page.locator('.tm-sheet-h h2').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 300, { steps: 5 });
  expect(await sheetTop(page)).toBe(top);
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(await historyLength(page)).toBe(before);
  await page.context().close();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`phone sheets show a grabber in ${colorScheme}`, async ({ browser }) => {
    const page = await openApp(browser, { colorScheme });
    const sheet = await openNewSpark(page);
    const header = page.locator('.tm-sheet-h');
    const grabber = await header.evaluate((node) => {
      const style = getComputedStyle(node, '::before');
      return {
        width: style.width,
        height: style.height,
        action: getComputedStyle(node).touchAction,
      };
    });
    expect(grabber).toEqual({ width: '36px', height: '4px', action: 'none' });
    await shoot(page, `phone-sheet-new-spark-${colorScheme}`);
    await sheet.getByRole('button', { name: 'Close' }).tap();
    const commands = await openCommands(page);
    await expect(commands).toBeVisible();
    await shoot(page, `phone-sheet-commands-${colorScheme}`);
    await page.context().close();
  });
}

async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: 'disabled' });
}
