import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import {
  expectInsideViewport,
  expectNoSidewaysScroll,
  openSettings,
  openTouch,
  PHONE,
  smallTextInputs,
} from './responsive-kit.ts';
import { animationsSettled } from './settle.ts';
import { clickSettings, openDestination } from './command-menu.ts';
import { asPairedPhone } from './paired-phone.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openSettingsDialog(page: Page) {
  await page.goto('/');
  await clickSettings(page);
  const dialog = page.getByRole('dialog', { name: 'General' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const search = (page: Page) => page.getByRole('combobox', { name: 'Search settings' });
const results = (page: Page) => page.getByRole('listbox', { name: 'Matching settings' });
const sections = (page: Page) => page.getByRole('tablist', { name: 'Settings sections' });

async function noViolations(page: Page, theme: string, screen: string) {
  await page.evaluate((skin) => (document.documentElement.dataset.skin = skin), theme);
  await page.evaluate(() => document.fonts.ready);
  await animationsSettled(page);
  const found = await new AxeBuilder({ page }).include('.set-nav').withTags(WCAG_TAGS).analyze();
  expect(
    found.violations.map((violation) => `${theme} ${screen}: ${violation.id}`),
    screen,
  ).toEqual([]);
}

test('the sidebar destinations expose notifications and leave pull requests to the GitHub page', async ({
  page,
}) => {
  const dialog = await openSettingsDialog(page);
  await expect(sections(page).getByRole('tab')).toHaveText([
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
  ]);
  await expect(sections(page).getByRole('tab', { selected: true })).toHaveText('General');
  await expect(dialog.getByRole('switch', { name: 'Morning brief' })).toBeVisible();
  await expect(dialog.getByRole('radiogroup', { name: 'Status companion' })).toBeVisible();
  await sections(page).getByRole('tab', { name: 'Integrations' }).click();
  const integrations = page.getByRole('dialog', { name: 'Integrations' });
  await expect(integrations.getByText('Connectors')).toBeVisible();
  await expect(
    integrations.getByRole('switch', { name: 'Follow up on pull requests' }),
  ).toHaveCount(0);
});

test('search finds Morning brief and opens Notifications focused on it', async ({ page }) => {
  await openSettingsDialog(page);
  await search(page).fill('Morning brief');
  await expect(sections(page)).toHaveCount(0);
  const option = results(page).getByRole('option', { name: /^Morning brief/ });
  await expect(option).toContainText('General · Notifications');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(search(page)).toHaveAttribute('aria-activedescendant', /.+/);
  await search(page).press('Enter');

  const dialog = page.getByRole('dialog', { name: 'General' });
  const brief = dialog.getByRole('switch', { name: 'Morning brief' });
  await expect(brief).toBeFocused();
  await expect(dialog.locator('.set-row[data-found]')).toContainText('Morning brief');
  await expect(search(page)).toHaveValue('');
  await expect(sections(page).getByRole('tab', { name: 'General' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Tab');
  await expect(dialog.locator('[data-found]')).toHaveCount(0);
});

test('search finds a Spark assistant row under Assistant', async ({ page }) => {
  await openSettingsDialog(page);
  await search(page).fill('ask spark acts');
  const option = results(page).getByRole('option', { name: /^When Ask Spark acts/ });
  await expect(option).toContainText('Assistant');
  await search(page).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Assistant' });
  await expect(dialog.locator('.set-row[data-found]')).toContainText('When Ask Spark acts');
});

test('search finds About me and leads to the Memory page, and key facts are gone', async ({
  page,
}) => {
  await openSettingsDialog(page);
  await search(page).fill('key facts');
  await expect(page.getByText('No settings match “key facts”.')).toBeVisible();
  await search(page).fill('about me');
  const option = results(page).getByRole('option', { name: /^About me/ });
  await expect(option).toContainText('More · Memory');
  await option.click();
  const memory = page.getByRole('main', { name: 'Memory' });
  await expect(page.locator('.set-panel')).toHaveCount(0);
  await expect(memory.locator('.about-me[data-found]')).toBeVisible();
  await expect(memory.getByRole('textbox', { name: 'About me' })).toBeFocused();
});

test('leaving Memory before About me loads drops the search highlight', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/about-me', async (route) => {
    await held;
    await route.continue();
  });
  await openSettingsDialog(page);
  await search(page).fill('about me');
  await results(page)
    .getByRole('option', { name: /^About me/ })
    .click();
  const memory = page.getByRole('main', { name: 'Memory' });
  await expect(memory).toBeVisible();
  await openDestination(page, 'Analytics');
  await expect(memory).toHaveCount(0);
  release();
  await openDestination(page, 'Memory');
  await expect(memory.getByRole('textbox', { name: 'About me' })).toBeVisible();
  await expect(memory.locator('[data-found]')).toHaveCount(0);
});

test('on a paired device GitHub stays in Settings and a row whose control is off still takes focus', async ({
  page,
}) => {
  await asPairedPhone(page);
  await openSettingsDialog(page);
  await search(page).fill('follow up on');
  await search(page).press('Enter');
  const pulls = page.getByRole('dialog', { name: 'Integrations' });
  const followUp = pulls.getByRole('switch', { name: 'Follow up on pull requests' });
  await expect(followUp).toBeFocused();
  await followUp.click();
  await expect(followUp).not.toBeChecked();

  await search(page).fill('fix failing');
  await search(page).press('Enter');
  const row = pulls.locator('.set-row[data-found]');
  await expect(row).toContainText('Fix failing checks');
  await expect(row).toBeFocused();
  await search(page).focus();
  await expect(pulls.locator('[data-found]')).toHaveCount(0);
  await expect(pulls.locator('.set-row[tabindex]')).toHaveCount(0);
  await expect(pulls.getByRole('group', { name: 'Pull request automation' })).toBeVisible();
  await expect(pulls).toContainText('Reviews are set on your Mac.');
  await expect(pulls.getByRole('switch', { name: 'Review automatically' })).toHaveCount(0);
});

test('Help rows are found', async ({ page }) => {
  await openSettingsDialog(page);
  await search(page).fill('diagnostics');
  await expect(results(page).getByRole('option', { name: /^Diagnostics/ })).toContainText(
    'About · Help',
  );
});

test('the search works from the keyboard', async ({ page }) => {
  await openSettingsDialog(page);
  await search(page).focus();
  await page.keyboard.type('compact');
  const options = results(page).getByRole('option');
  await expect(options).toHaveText([
    /^Compact automatically at/,
    /^Compact at a natural break/,
    /^Compact idle conversations/,
    /^Compact when the prompt cache has expired/,
  ]);
  await search(page).fill('github');
  await expect(page.getByText('No settings match “github”.')).toBeVisible();
  await search(page).fill('hosted');
  await expect(options.first()).toHaveText(/^Hosted Spark\s*Hosted Spark$/);
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  const count = await options.count();
  expect(count).toBeGreaterThan(1);
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(options.first()).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Hosted Spark' })).toBeVisible();
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveValue('');

  await page.keyboard.type('zzzz');
  await expect(page.getByRole('status').filter({ hasText: 'No settings match' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search(page)).toHaveValue('');
  await expect(sections(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Hosted Spark' })).toBeVisible();

  await page.keyboard.type('wait before');
  await page.keyboard.press('Enter');
  const chats = page.getByRole('dialog', { name: 'Chats' });
  const wait = chats.getByRole('button', {
    name: 'Wait before going on without your answer',
    exact: true,
  });
  await expect(wait).toBeFocused();

  await search(page).focus();
  await page.keyboard.press('Escape');
  await expect(chats).toHaveCount(0);
});

test('search works at phone width', async ({ browser }) => {
  const page = await openTouch(browser, PHONE, 'home');
  await openSettings(page, true);
  await page.getByRole('button', { name: 'Find a setting' }).tap();
  await expect(sections(page)).toBeVisible();
  await expect(search(page)).toBeFocused();
  await expectInsideViewport(page, search(page));
  expect(await smallTextInputs(page)).toEqual([]);
  await search(page).fill('brief');
  const option = results(page).getByRole('option', { name: /^Morning brief/ });
  await expectInsideViewport(page, option);
  await option.tap();
  const dialog = page.getByRole('dialog', { name: 'General' });
  await expect(dialog.getByRole('switch', { name: 'Morning brief' })).toBeFocused();
  await expectInsideViewport(page, dialog.getByRole('switch', { name: 'Morning brief' }));
  await expect(sections(page)).toBeHidden();
  await page.getByRole('button', { name: 'Settings sections' }).tap();
  await expect(sections(page).getByRole('tab', { selected: true })).toHaveText('General');
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: 'Settings sections' })).toBeFocused();
  await expectNoSidewaysScroll(page);
  await page.close();
});

for (const theme of ['light', 'graphite']) {
  test(`the sidebar and its search pass axe in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openSettingsDialog(page);
    await noViolations(page, theme, 'groups');
    await search(page).fill('compact');
    await expect(results(page)).toBeVisible();
    await noViolations(page, theme, 'search results');
    await search(page).fill('zzzz');
    await noViolations(page, theme, 'no results');
  });
}

test('search stays in view while scrolling sections and finds the color mode', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 400 });
  await openSettingsDialog(page);
  const field = search(page);
  await animationsSettled(page);
  const top = (await field.boundingBox())!.y;
  const about = sections(page).getByRole('tab', { name: 'About' });
  await about.scrollIntoViewIfNeeded();
  await expect(about).toBeInViewport();
  expect(await sections(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(field).toBeInViewport();
  expect((await field.boundingBox())!.y).toBeCloseTo(top, 0);
  await field.fill('color mode');
  await results(page)
    .getByRole('option', { name: /^Color mode/ })
    .click();
  await expect(
    page.getByRole('radiogroup', { name: 'Color mode' }).getByRole('radio', { checked: true }),
  ).toBeFocused();
});

test('search reveals collapsed controls and leaves other groups closed', async ({ page }) => {
  const dialog = await openSettingsDialog(page);
  await dialog.getByRole('tab', { name: 'Chats' }).click();
  const cold = page.getByRole('switch', { name: 'Compact when the prompt cache has expired' });
  await expect(page.locator('.settings-group > summary')).toHaveCount(3);
  await expect(cold).toBeHidden();
  await search(page).fill('cache');
  await results(page)
    .getByRole('option', { name: /^Compact when/ })
    .click();
  await expect(cold).toBeFocused();
  await expect(cold).toBeInViewport();
  await expect(page.locator('.settings-group[open]')).toHaveCount(1);
  await search(page).fill('Suggest as I type');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('switch', { name: 'Suggest as I type' })).toBeFocused();
});

test('switching pages at phone width resets the scroll position without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await openSettingsDialog(page);
  const picker = page.getByRole('button', { name: 'Settings sections' });
  await picker.click();
  await sections(page).getByRole('tab', { name: 'Chats' }).click();
  await page
    .locator('.settings-content')
    .evaluate((element) => (element.scrollTop = element.scrollHeight));
  expect(
    await page.locator('.settings-content').evaluate((element) => element.scrollTop),
  ).toBeGreaterThan(0);
  await picker.click();
  await sections(page).getByRole('tab', { name: 'Integrations' }).click();
  await expect(page.getByRole('dialog', { name: 'Integrations' })).toBeVisible();
  expect(await page.locator('.settings-content').evaluate((element) => element.scrollTop)).toBe(0);
  await picker.click();
  await sections(page).getByRole('tab', { name: 'AI providers' }).click();
  await page.getByRole('radio', { name: 'Usage' }).click();
  await expect(page.getByText('No replies in this period yet.')).toBeVisible();
  expect(
    await page
      .locator('.settings-content')
      .evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBe(0);
});

test('setting help previews and pins without shifting controls or closing Settings', async ({
  page,
}) => {
  const dialog = await openSettingsDialog(page);
  const help = dialog.getByRole('button', { name: 'More about What should Spark call you?' });
  const input = dialog.locator('.spark-name');
  const tip = dialog.getByRole('tooltip');
  await animationsSettled(page);
  const before = await input.boundingBox();
  await help.hover();
  await expect(tip).toContainText('Changes save automatically.');
  await help.click();
  await dialog.locator('.settings-content').dispatchEvent('scroll');
  await page.mouse.move(0, 0);
  await expect(tip).toBeVisible();
  expect(await input.boundingBox()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await input.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(help).toBeFocused();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(tip).toHaveCount(0);
  await input.fill('');
  await expect(dialog.getByText('Enter a name to save it.')).toBeVisible();
});

test('setting help fits on a phone and dismisses on outside tap', async ({ browser }) => {
  const page = await openTouch(browser, PHONE, 'home');
  await openSettings(page, true);
  await page.getByRole('button', { name: 'More about What should Spark call you?' }).tap();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await expectInsideViewport(page, tip);
  await page.locator('#set-title').tap();
  await expect(tip).toHaveCount(0);
  await page.context().close();
});
