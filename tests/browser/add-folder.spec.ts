import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { REMOTE_CARD_ANSWERING_DEFAULT } from '../../packages/contracts/src/remote.ts';
import {
  ADD_FOLDER,
  browseTo,
  CLONE_REPO,
  keepPlainFolder,
  plainFolderNotice,
} from './add-folder-kit.ts';
import { resetTestDatabase } from './database.ts';
import { CLONE_TEST_ROOT } from './stub-config.ts';
import { openChats, openFromMore } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';
import { openDestination, clickSettings } from './command-menu.ts';
import { newChatBox } from './home-kit.ts';

let base = '';

test.beforeEach(async ({ page }) => {
  mkdirSync(CLONE_TEST_ROOT, { recursive: true });
  base = realpathSync(mkdtempSync(path.join(CLONE_TEST_ROOT, 'add-folder-')));
  await page.setViewportSize({ width: 1280, height: 800 });
});

test.afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function gitRepo(name: string): string {
  const folder = path.join(base, name);
  mkdirSync(folder);
  execFileSync('git', ['init', '-q', folder]);
  return folder;
}

const SWITCHES = {
  settings: true,
  connections: true,
  agentMode: true,
  highRiskCards: true,
  signIns: true,
  reset: true,
  devices: false,
  passkeys: true,
  terminal: false,
  terminalApprove: false,
  notifications: false,
  notifyUpdates: false,
  notifyAwayOnly: true,
  artifacts: false,
  artifactShare: false,
  otherComputers: false,
  meetingAssistant: false,
};

async function actAsPhone(page: Page, projects: boolean) {
  await page.route('**/api/remote/session', (route) =>
    route.fulfill({
      json: {
        remote: true,
        device: { id: '6f1c2b8e-4d1a-4f8e-9a51-1b2c3d4e5f60', name: 'Test phone' },
        address: 'mac.tail1234.ts.net',
        switches: { ...SWITCHES, projects },
        cardAnswering: REMOTE_CARD_ANSWERING_DEFAULT,
        passkey: false,
      },
    }),
  );
}

async function openHomeComposer(page: Page) {
  await page.goto('/');
  await openDestination(page, 'Home');
  const composer = await newChatBox(page);
  return composer;
}

test('the composer menu offers Add folder, Clone and Without a camp, keeps the draft and returns focus', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  const repo = gitRepo('shop-app');
  const composer = await openHomeComposer(page);
  const draft = composer.getByRole('textbox').first();
  await draft.fill('Add a CSV export');
  const chip = composer.getByRole('button', { name: 'Choose camp' });
  await chip.click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  const rows = menu.locator('button.mopt');
  await expect(rows.nth(-3)).toHaveAccessibleName(ADD_FOLDER);
  await expect(rows.nth(-2)).toHaveAccessibleName(CLONE_REPO);
  await expect(rows.last()).toHaveAccessibleName('Without a camp');
  await expect(rows.nth(-3)).toContainText('Pick or make a folder on this Mac');

  await rows.nth(-3).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(chip).toBeFocused();
  await expect(draft).toHaveValue('Add a CSV export');

  await chip.click();
  await menu.getByRole('button', { name: ADD_FOLDER }).click();
  await browseTo(dialog, repo);
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(dialog).toHaveCount(0);
  const linked = composer.getByRole('button', { name: 'Camp folders: shop-app' });
  await expect(linked).toBeFocused();
  await expect(plainFolderNotice(page, 'shop-app')).toHaveCount(0);
  await expect(draft).toHaveValue('Add a CSV export');
});

test('Settings → Camps makes a new folder and, when asked, a git repository', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.goto('/');
  await clickSettings(page);
  await page.getByRole('dialog', { name: 'General' }).getByRole('tab', { name: 'Camps' }).click();
  const add = page.getByRole('group', { name: 'Add a camp' }).getByRole('button', {
    name: 'Add folder…',
  });
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
  await browseTo(dialog, base);
  await dialog.getByRole('button', { name: 'New folder' }).click();
  const name = dialog.getByRole('textbox', { name: 'New folder name' });
  await expect(name).toBeFocused();
  await name.fill('../escape');
  await name.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Folder names can’t contain / or :.');
  await page.keyboard.press('Escape');
  await expect(name).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'New folder' })).toBeFocused();

  await page.keyboard.press('Enter');
  await name.fill('invoice-tool');
  await name.press('Enter');
  await expect(dialog.locator('.fdlg-path')).toHaveText(path.join(base, 'invoice-tool'));
  await dialog.getByRole('button', { name: 'Use this folder' }).click();

  const notice = plainFolderNotice(page, 'invoice-tool');
  await expect(notice).toContainText('isn’t a git repository');
  const toggle = notice.getByRole('switch', { name: 'Make it a git repository' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await notice.getByRole('button', { name: 'Done' }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => existsSync(path.join(base, 'invoice-tool', '.git'))).toBe(true);
  await expect(page.getByRole('list', { name: 'Linked folders' })).toContainText('invoice-tool');
  await expect(add).toBeFocused();
});

test('New camp… in Move to camp adds a folder and moves the chat into it', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Loose chat' }]);
  const repo = gitRepo('billing');
  await openChats(page);
  const sidebar = page.getByRole('navigation', { name: 'Camps' });
  await sidebar.getByRole('listitem').filter({ hasText: 'Loose chat' }).hover();
  await sidebar.getByRole('button', { name: 'Options for Loose chat' }).click();
  const menu = page.getByRole('menu', { name: 'Options for Loose chat' });
  await menu.getByRole('menuitem', { name: 'Move to camp' }).focus();
  await page.keyboard.press('ArrowRight');
  const move = page.getByRole('menu', { name: 'Move to camp' });
  await move.getByRole('menuitem', { name: 'New camp…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
  await expect(dialog).toHaveAttribute('aria-label', 'Choose a camp folder');
  await browseTo(dialog, repo);
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sidebar.locator('.pblock', { hasText: 'billing' }).locator('li.row .tt')).toHaveText(
    ['Loose chat'],
  );
});

test('on a paired device Add folder browses the Mac and can make a folder there', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  await actAsPhone(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  const composer = await openHomeComposer(page);
  await composer.getByRole('button', { name: 'Choose camp' }).click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  const add = menu.getByRole('button', { name: ADD_FOLDER });
  await expect(add).toContainText('Pick or make a folder on your Mac');
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
  await browseTo(dialog, base);
  await dialog.getByRole('button', { name: 'New folder' }).click();
  await dialog.getByRole('textbox', { name: 'New folder name' }).fill('from-phone');
  await dialog.getByRole('button', { name: 'Make folder' }).click();
  await expect(dialog.locator('.fdlg-path')).toHaveText(path.join(base, 'from-phone'));
  expect(existsSync(path.join(base, 'from-phone'))).toBe(true);
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await keepPlainFolder(page, 'from-phone');
  await composer.getByRole('button', { name: /^Chat details/ }).click();
  await expect(composer.getByRole('button', { name: 'Camp folders: from-phone' })).toBeVisible();
});

test('on a paired device with the switch off the rows stay, disabled, with the reason', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  await actAsPhone(page, false);
  await page.setViewportSize({ width: 390, height: 844 });
  const composer = await openHomeComposer(page);
  await composer.getByRole('button', { name: 'Choose camp' }).click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  for (const name of [ADD_FOLDER, CLONE_REPO]) {
    const row = menu.getByRole('button', { name });
    await expect(row).toBeDisabled();
    await expect(row).toContainText('Turned off for remote control on your Mac');
  }
});

test('the folder picker has places, a typed path, keys, marks and says when access is refused', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  const repo = gitRepo('shop');
  mkdirSync(path.join(base, 'plain'));
  const locked = path.join(base, 'locked');
  mkdirSync(locked);
  chmodSync(locked, 0o000);
  try {
    const linked = await page.request.post('/api/projects', { data: { rootPath: repo } });
    expect(linked.ok()).toBe(true);
    await page.goto('/');
    await clickSettings(page);
    await page.getByRole('dialog', { name: 'General' }).getByRole('tab', { name: 'Camps' }).click();
    await page
      .getByRole('group', { name: 'Add a camp' })
      .getByRole('button', { name: 'Add folder…' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
    await expect(dialog.locator('.fdlg-path')).toHaveText(base);
    const places = dialog.getByRole('navigation', { name: 'Places' });
    await expect(places.getByRole('button', { name: 'Home' })).toBeVisible();

    const shop = dialog.getByRole('button', { name: 'shop', exact: true });
    await expect(shop).toHaveAccessibleDescription('Camp Git');
    await expect(dialog.getByRole('button', { name: 'plain', exact: true })).not.toHaveAttribute(
      'aria-describedby',
    );

    await dialog.getByRole('button', { name: 'locked', exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('button', { name: 'plain', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(dialog.locator('.fdlg-path')).toHaveText(path.join(base, 'plain'));
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.locator('.fdlg-path')).toHaveText(base);

    const goTo = dialog.getByRole('textbox', { name: 'Go to folder' });
    await goTo.fill('relative/path');
    await goTo.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(
      'Type a full path, like /Volumes/Work or ~/Code.',
    );
    await goTo.fill(locked);
    await goTo.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('permission to open this folder');
    await expect(dialog.getByRole('button', { name: 'Use this folder' })).toBeDisabled();
    await expect(places.getByRole('button', { name: 'Home' })).toBeVisible();
    await places.getByRole('button', { name: 'Home' }).click();
    await expect(dialog.getByRole('list', { name: 'Folders' })).toBeVisible();
  } finally {
    chmodSync(locked, 0o755);
  }
});

test('the empty Map keeps the git choice open after its first project appears', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  const folder = path.join(base, 'first-map');
  mkdirSync(folder);
  await page.goto('/');
  await openFromMore(page, 'Map');
  await expect(page.getByRole('heading', { name: 'No camps on the map yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a camp' }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose a camp folder' });
  await browseTo(dialog, folder);
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(page.getByRole('heading', { name: 'No camps on the map yet' })).toHaveCount(0);
  await keepPlainFolder(page, 'first-map');
});

test('the composer menu finds any project past the five recent ones', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  for (const name of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf']) {
    const linked = await page.request.post('/api/projects', { data: { rootPath: gitRepo(name) } });
    expect(linked.ok()).toBe(true);
  }
  const composer = await openHomeComposer(page);
  await composer.getByRole('button', { name: 'Choose camp' }).click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  await expect(menu.getByRole('button', { name: /^alpha/ })).toHaveCount(0);
  const search = menu.getByRole('searchbox', { name: 'Find a camp' });
  await search.fill('ALP');
  await expect(menu.getByRole('button', { name: /^alpha/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: /^golf/ })).toHaveCount(0);
  await search.fill('nothing-here');
  await expect(menu.getByRole('status')).toHaveText('No camp matches “nothing-here”.');
  await search.fill('alpha');
  await menu.getByRole('button', { name: /^alpha/ }).click();
  await expect(composer.getByRole('button', { name: /^Camp folders: alpha/ })).toBeVisible();
});
