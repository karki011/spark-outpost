import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { repoWithRemote } from '../../apps/server/test/ship-support.ts';
import { pickPermission } from './permissions-kit.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import {
  chatMenuButton,
  chatMenuDot,
  closeChatMenu,
  expectHeaderPane,
  headerPaneItem,
  openChatMenu,
  toggleHeaderPane,
} from './header-menu.ts';
import { turnDone } from './project-chat-kit.ts';
import { animationsSettled } from './settle.ts';

const SHOTS = process.env.SPARK_SHOTS ?? '';
const SKINS = [
  null,
  'light',
  'dark',
  'graphite',
  'apricot',
  'void',
  'fjord',
  'moss',
  'lagoon',
  'plum',
  'sage',
  'aurora',
  'iris',
  'contrast',
] as const;

test.describe.configure({ timeout: 90_000 });
let base = '';

test.beforeEach(async () => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-chat-terminal-ui-')));
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
});

test.afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

const dock = (page: Page) => page.getByRole('region', { name: 'Terminal' });
const screenText = (page: Page) => dock(page).locator('.xterm-accessibility');

async function shot(target: Page | Locator, name: string) {
  if (SHOTS) await target.screenshot({ path: path.join(SHOTS, `chat-terminal-${name}.png`) });
}

async function newChat(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
}

async function newChatIn(page: Page, root: string) {
  const response = await page.request.post('/api/projects', { data: { rootPath: root } });
  expect(response.ok()).toBe(true);
  await newChat(page);
  await page.locator('.ctx-repo').click();
  const menu = page.getByRole('dialog', { name: 'Project folders' });
  await menu.getByRole('button', { name: new RegExp(`^${path.basename(root)}`) }).click();
  await page.keyboard.press('Escape');
}

async function createdShellId(page: Page): Promise<string> {
  const response = await page.waitForResponse(
    (candidate) => candidate.url().endsWith('/api/terminal/shells') && candidate.status() === 201,
  );
  return ((await response.json()) as { id: string }).id;
}

async function runSleep(page: Page, sessionId: string) {
  await page.keyboard.type('sleep 100');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const busy = await page.request.get(`/api/terminal/sessions/${sessionId}/busy`);
      return ((await busy.json()) as { command: string | null }).command;
    })
    .toBe('sleep 100');
}

async function runPwd(page: Page, marker: string) {
  await expect(dock(page).locator('.term-light.open')).toBeVisible();
  await page.keyboard.type(`echo "${marker}:$(pwd)"`);
  await page.keyboard.press('Enter');
}

test('a chat without a project opens a terminal in the home folder @packaged', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 860 });
  await newChat(page);
  const button = chatMenuButton(page);
  await openChatMenu(page);
  const item = headerPaneItem(page, 'Terminal');
  await expect(item).toHaveAttribute('aria-keyshortcuts', 'Control+`');
  await expect(item).toHaveAttribute('aria-checked', 'false');
  await expect(item.locator('kbd')).toHaveCount(2);

  await item.click();
  await expect(dock(page)).toBeVisible();
  await expect(dock(page).getByRole('button', { name: '~', exact: true })).toBeVisible();
  await runPwd(page, 'home');
  await expect(screenText(page)).toContainText(`home:${realpathSync(os.homedir())}`);
  await shot(page, 'home');

  await page.keyboard.press('Control+Backquote');
  await expect(dock(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press('Control+Backquote');
  await expect(screenText(page)).toContainText('home:');
  await expectHeaderPane(page, 'Terminal', true);
});

test('a project chat opens in its folder, keeps tabs while hidden and per chat', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 860 });
  const root = path.join(base, 'widgets');
  mkdirSync(root);
  await newChatIn(page, root);
  await toggleHeaderPane(page, 'Terminal');

  await expect(
    dock(page).getByRole('button', { name: 'my files · widgets', exact: true }),
  ).toBeVisible();
  await expect(dock(page).locator('.term-tab-pick[aria-pressed="true"]')).toHaveAttribute(
    'title',
    root,
  );
  await runPwd(page, 'project');
  await expect(screenText(page)).toContainText(`project:${root}`);

  await dock(page).getByRole('button', { name: 'New terminal' }).click();
  const tabs = dock(page).getByRole('group', { name: 'Terminals' });
  await expect(
    tabs.getByRole('button', { name: 'my files · widgets (2)', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'project-tabs');

  await tabs.getByRole('button', { name: 'Close my files · widgets (2)' }).click();
  await expect(tabs.getByRole('button', { name: /^my files · widgets/ })).toHaveCount(1);
  await expect(screenText(page)).toContainText(`project:${root}`);

  await dock(page).getByRole('button', { name: 'Hide terminal' }).click();
  await expect(dock(page)).toHaveCount(0);
  await expect(chatMenuButton(page)).toHaveAccessibleName('Chat actions. Terminal running.');
  await expect(chatMenuDot(page)).toBeVisible();
  await openChatMenu(page);
  await expect(headerPaneItem(page, 'Terminal')).toContainText('Running');
  await expect(headerPaneItem(page, 'Terminal').locator('.head-menu-dot')).toBeVisible();
  await closeChatMenu(page);

  await page.getByRole('button', { name: 'New thread' }).first().click();
  await expect(chatMenuDot(page)).toHaveCount(0);
  await openChatMenu(page);
  await expect(headerPaneItem(page, 'Terminal')).toHaveAttribute('aria-checked', 'false');
  await headerPaneItem(page, 'Terminal').click();
  await expect(dock(page).getByRole('button', { name: '~', exact: true })).toBeVisible();
  await expect(screenText(page)).not.toContainText('project:');
});

test('a Do chat with a worktree opens its terminal in the worktree', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 860 });
  const repo = await repoWithRemote(base, 'gadgets');
  await newChatIn(page, repo.root);
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  await pickPermission(page, 'Ask before edits');
  await page.keyboard.press('Escape');
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Add a line to the notes #edit #plan');
  await input.press('Enter');
  await page
    .getByRole('group', { name: /^Edit .+\?$/ })
    .getByRole('button', { name: 'Allow', exact: true })
    .click();
  await turnDone(page, 15_000);
  const branch = (await page.locator('.ctxbar .chat-branch .ctx-branch-name').textContent()) ?? '';
  expect(branch).toMatch(/^spark\//);

  await page.keyboard.press('Control+Backquote');
  await expect(
    dock(page).getByRole('button', { name: `${branch} · worktree`, exact: true }),
  ).toBeVisible();
  const chats = await page.request.get('/api/conversations');
  const [chat] = (await chats.json()) as { id: string }[];
  const workspace = await page.request.get(`/api/conversations/${chat!.id}/workspace`);
  const { current } = (await workspace.json()) as { current: { path: string } };
  expect(current.path).not.toBe(repo.root);
  await expect(dock(page).locator('.term-tab-pick[aria-pressed="true"]')).toHaveAttribute(
    'title',
    current.path,
  );
  await runPwd(page, 'worktree');
  await expect(screenText(page)).toContainText(`worktree:${realpathSync(current.path)}`);
  await shot(page, 'worktree');
});

test('closing a tab that is running something asks first @packaged', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 860 });
  await newChat(page);
  await toggleHeaderPane(page, 'Terminal');
  await expect(dock(page).locator('.term-light.open')).toBeVisible();
  const created = createdShellId(page);
  await dock(page).getByRole('button', { name: 'New terminal' }).click();
  const id = await created;
  await expect(dock(page).locator('.term-light.open')).toHaveCount(2);
  await runSleep(page, id);

  const tabs = dock(page).getByRole('group', { name: 'Terminals' });
  const closeBusy = tabs.getByRole('button', { name: 'Close ~ (2)' });
  const confirm = dock(page).getByRole('group', { name: 'Stop sleep 100?' });
  await closeBusy.click();
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Hold to stop' })).toBeFocused();
  await shot(page, 'stop-confirm');

  await confirm.getByRole('button', { name: 'Keep running' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(closeBusy).toBeFocused();
  await expect(tabs.getByRole('button', { name: '~ (2)', exact: true })).toBeVisible();

  await closeBusy.click();
  await expect(confirm.getByRole('button', { name: 'Hold to stop' })).toBeFocused();
  await page.keyboard.down('Space');
  await page.waitForTimeout(1700);
  await page.keyboard.up('Space');
  await expect(tabs.getByRole('button', { name: '~ (2)', exact: true })).toHaveCount(0);
  await expect(confirm).toHaveCount(0);

  await tabs.getByRole('button', { name: 'Close ~', exact: true }).click();
  await expect(dock(page)).toHaveCount(0);
  await expect(chatMenuButton(page)).toHaveAccessibleName('Chat actions.');
  await expect(chatMenuDot(page)).toHaveCount(0);
});

test('the terminal panel has no serious contrast or ARIA issues in any theme', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1300, height: 860 });
  await newChat(page);
  const created = createdShellId(page);
  await toggleHeaderPane(page, 'Terminal');
  const id = await created;
  await expect(dock(page).locator('.term-light.open')).toBeVisible();
  await runPwd(page, 'a11y');
  await expect(screenText(page)).toContainText('a11y:');
  await runSleep(page, id);
  await dock(page).getByRole('button', { name: 'Close ~' }).click();
  await expect(dock(page).getByRole('group', { name: 'Stop sleep 100?' })).toBeVisible();

  const found: { skin: string; rule: string; targets: string[] }[] = [];
  for (const skin of SKINS) {
    await page.evaluate((next) => {
      if (next) document.documentElement.dataset.skin = next;
      else delete document.documentElement.dataset.skin;
    }, skin);
    await animationsSettled(page);
    const results = await new AxeBuilder({ page })
      .include('#terminal-dock')
      .include('.head-r')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    for (const violation of results.violations) {
      if (violation.impact !== 'serious' && violation.impact !== 'critical') continue;
      found.push({
        skin: skin ?? 'system',
        rule: violation.id,
        targets: violation.nodes.map((node) => node.target.join(' ')),
      });
    }
    if (skin === 'graphite' || skin === 'apricot') await shot(dock(page), `panel-${skin}`);
  }
  expect(found).toEqual([]);
});

test('at phone width the terminal is a full-height sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 860 });
  await newChat(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await toggleHeaderPane(page, 'Terminal');
  await expect(dock(page).locator('.term-light.open')).toBeVisible();
  const box = await dock(page).boundingBox();
  expect(box?.height).toBeGreaterThan(700);
  await expect(dock(page).getByRole('separator', { name: 'Resize terminal' })).toBeHidden();
  await shot(page, 'phone');
  await dock(page).getByRole('button', { name: 'Hide terminal' }).click();
  await expect(dock(page)).toHaveCount(0);
});
