import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { permissionChip, pickMode } from './permissions-kit.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { turnDone, turnMood } from './project-chat-kit.ts';

const SHOTS = process.env.M2_SCREENSHOTS ?? '';
const THEMES = [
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
  'system',
];

let base = '';
let appRoot = '';
const notes = () => path.join(appRoot, 'notes.txt');

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-approvals-')));
  appRoot = path.join(base, 'app');
  mkdirSync(appRoot);
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

test.beforeEach(async () => {
  writeFileSync(notes(), 'Remember the milk\n');
  await resetTestDatabase({
    onboarded: true,
    connected: ['claude', 'codex'],
    defaultLevel: 'hands-off',
  });
});

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `m2-${name}.png`) });
}

async function doChat(page: Page) {
  const response = await page.request.post('/api/projects', { data: { rootPath: appRoot } });
  expect(response.ok()).toBe(true);
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await page.locator('.ctx-repo').click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  await menu.getByRole('button', { name: /^app/ }).click();
  await expect(menu.getByRole('list', { name: 'Linked repos' })).toContainText('app');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  const panel = page.getByRole('dialog', { name: 'Model, effort, and permissions' });
  await expect(panel.getByRole('radio', { name: /Fake Fast/ })).toBeVisible();
  await panel.getByRole('tab', { name: /Permissions/ }).click();
  const modes = panel.getByRole('radiogroup', { name: 'Agent mode' });
  await expect(modes.getByRole('radio', { name: 'Plan', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await pickMode(page, 'Manual');
  await expect(panel.getByRole('tab', { name: /Permissions/ })).toHaveText(/Manual$/);
  await expect(permissionChip(page)).toHaveAccessibleName('Permissions: Manual');
  await shot(page, 'level-picker');
  await page.keyboard.press('Escape');
  return page.getByRole('textbox', { name: 'Message' });
}

async function send(page: Page, text: string) {
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(text);
  await input.press('Enter');
}

const card = (page: Page, name: RegExp) => page.getByRole('group', { name });

async function settled(target: Locator) {
  await expect(target).toBeVisible({ timeout: 15_000 });
  await target.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    ),
  );
  let last = '';
  await expect
    .poll(async () => {
      const box = JSON.stringify(await target.boundingBox());
      const steady = box === last;
      last = box;
      return steady;
    })
    .toBe(true);
}

test('asks before a command and runs it after Allow, from the keyboard', async ({ page }) => {
  await doChat(page);
  await send(page, 'Run the tests #approve');
  const approval = card(page, /^Run .+\?$/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  await expect(approval.locator('.appr-h code')).toHaveText('pnpm lint -- groupMessages');
  await expect(approval).not.toContainText("It isn't on the camp's allowlist yet");
  await approval.getByRole('button', { name: 'Details' }).click();
  await expect(approval).toContainText("It isn't on the camp's allowlist yet");
  await expect(turnMood(page)).toHaveText('waiting for you');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await shot(page, 'approval-command');

  await page.reload();
  const status = page.locator('.cstatus').getByRole('button', { name: /^Waiting for you/ });
  const question = card(page, /^Run .+\?$/).locator('.appr-h');
  await expect(question).toBeInViewport();
  await expect(status).toHaveCount(0);
  await page.locator('.thread .col').evaluate((element) => (element.style.paddingBottom = '200vh'));
  await page.locator('.thread').evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(question).not.toBeInViewport();
  await expect(status).toContainText('approve pnpm lint -- groupMessages');
  await status.focus();
  await page.keyboard.press('Enter');
  await expect(question).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, /^Run .+\?$/).getByRole('status')).toContainText('Chose: Allow.');
  await expect(page.locator('.md', { hasText: 'Done. fake-run=allowed' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(card(page, /^Run .+\?$/).getByRole('status')).toContainText('Chose: Allow.');
  await expect(page.locator('.trow', { hasText: '(you allowed it)' })).toHaveCount(0);
});

test('shows the diff for an edit and leaves the file alone after Deny', async ({ page }) => {
  const original = Array.from({ length: 30 }, (_, index) => `Note ${index + 1}`).join('\n');
  writeFileSync(notes(), `${original}\n`);
  await doChat(page);
  await send(page, 'Add a line to the notes #edit');
  const approval = card(page, /^Edit .+\?$/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  const figure = approval.getByRole('figure');
  await expect(figure).toContainText('notes.txt');
  await expect(approval.locator('.appr-h .appr-count')).toHaveText('+1 −0');
  await expect(figure.getByText('New file')).toHaveCount(0);
  const added = figure.locator('.dv-row.add');
  await expect(added).toHaveText('31+AddedEdited by the fake agent');
  const rows = figure.locator('.dv-row');
  await expect(rows).toHaveCount(4);
  await figure.getByRole('button', { name: 'Show 27 unchanged lines' }).click();
  await expect(rows).toHaveCount(31);
  await expect(rows.first()).toHaveText('11 Note 1');
  const wrap = figure.getByRole('button', { name: 'Wrap' });
  await expect(wrap).toHaveAttribute('aria-pressed', 'false');
  await wrap.click();
  await expect(wrap).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByRole('region', { name: 'Changes to notes.txt' })).toHaveClass(/wrap/);
  await expect(approval.getByRole('button', { name: 'Always allow in this camp' })).toHaveCount(0);
  await shot(page, 'approval-edit');
  await approval.getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.md', { hasText: 'fake-edit=denied' })).toBeVisible({
    timeout: 15_000,
  });
  expect(readFileSync(notes(), 'utf8')).toBe(`${original}\n`);
});

test('marks a new file in the diff', async ({ page }) => {
  rmSync(notes());
  await doChat(page);
  await send(page, 'Start the notes #edit');
  const approval = card(page, /^Edit .+\?$/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  const figure = approval.getByRole('figure');
  await expect(figure.getByText('New file')).toBeVisible();
  await expect(figure.locator('.dv-row.add')).toHaveText('1+AddedEdited by the fake agent');
  await approval.getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.md', { hasText: 'fake-edit=denied' })).toBeVisible({
    timeout: 15_000,
  });
});

test('"Always allow in this camp" adds the command to the allowlist', async ({ page }) => {
  await doChat(page);
  await send(page, 'Run the tests #approve');
  await card(page, /^Run .+\?$/)
    .getByRole('button', { name: 'Always allow' })
    .click();
  await page.getByRole('menuitem', { name: 'Always allow in this camp' }).click();
  await expect(page.locator('.md', { hasText: 'fake-run=allowed' })).toBeVisible({
    timeout: 15_000,
  });

  await page.locator('.ctx-repo').click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  await menu.getByRole('button', { name: /Commands that run without asking/ }).click();
  const list = menu.getByRole('list', { name: 'Allowed commands in app' });
  await expect(list).toContainText('pnpm lint -- groupMessages');
  await shot(page, 'allowlist');
  await page.keyboard.press('Escape');

  await send(page, 'Again #approve');
  await expect(page.locator('.md', { hasText: 'Done. fake-run=allowed' }).nth(1)).toBeVisible({
    timeout: 15_000,
  });
  await expect(card(page, /^Run .+\?$/)).toHaveCount(1);
  await expect(card(page, /^Run .+\?$/).getByRole('status')).toContainText(
    'Chose: Always allow in this camp.',
  );

  await page.locator('.ctx-repo').click();
  await expect(
    menu.getByRole('button', { name: /Commands that run without asking/ }),
  ).toHaveAttribute('aria-expanded', 'true');
  await list.getByRole('button', { name: 'Remove pnpm lint -- groupMessages' }).click();
  await expect(list).toHaveCount(0);
});

test('Stop while waiting cancels the approval and the run', async ({ page }) => {
  await doChat(page);
  await send(page, 'Run the tests #approve');
  await expect(card(page, /^Run .+\?$/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(turnMood(page)).toHaveText('stopped', { timeout: 15_000 });
  await expect(card(page, /^Run .+\?$/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
});

test('reverts an allowed edit after one confirmation', async ({ page }) => {
  await doChat(page);
  await send(page, 'Add a line to the notes #edit');
  await card(page, /^Edit .+\?$/)
    .getByRole('button', { name: 'Allow', exact: true })
    .click();
  await expect(page.locator('.md', { hasText: 'fake-edit=allowed' })).toBeVisible({
    timeout: 15_000,
  });
  expect(readFileSync(notes(), 'utf8')).toContain('Edited by the fake agent');
  await expect(page.getByRole('region', { name: /^Kept · / })).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'Work panel' });
  await panel.getByRole('tab', { name: 'Changes' }).click();
  await expect(panel.getByRole('tab', { name: 'Changes' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const changed = panel.getByRole('region', { name: 'Most changed files' });
  await expect(changed).toContainText('notes.txt');
  await expect(changed).toContainText('+1 −0');
  await shot(page, 'changes-tab');

  await page.getByRole('button', { name: 'Revert to before this run' }).click();
  const confirm = page.getByRole('group', { name: 'Revert to before this run' });
  await expect(confirm).toContainText('Revert 1 file?');
  await expect(confirm.getByRole('button', { name: 'Revert', exact: true })).toBeFocused();
  await confirm.getByRole('button', { name: 'Files' }).press('Enter');
  await expect(confirm.getByRole('listitem')).toHaveText('notes.txt changed');
  await shot(page, 'revert-confirm');
  await confirm.getByRole('button', { name: 'Revert', exact: true }).press('Enter');
  await expect(page.getByText('Reverted 1 file.')).toBeVisible();
  expect(readFileSync(notes(), 'utf8')).toBe('Remember the milk\n');
});

test('Codex offers Do with its own copy', async ({ page }) => {
  await doChat(page);
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  const panel = page.getByRole('dialog', { name: 'Model, effort, and permissions' });
  await panel.getByRole('tab', { name: 'Codex' }).click();
  await expect(panel.getByRole('tab', { name: 'Codex' })).toHaveAttribute('aria-selected', 'true');
  await panel.getByRole('tab', { name: /Permissions/ }).click();
  const modes = panel.getByRole('radiogroup', { name: 'Agent mode' });
  await expect(modes.getByRole('radio')).toHaveText([
    /^Read-only/,
    /^Ask every time/,
    /^Workspace access/,
    /^Auto review/,
    /^Full access/,
  ]);
  await expect(modes.getByRole('radio', { name: 'Read-only', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await pickMode(page, 'Full access');
  await expect(permissionChip(page)).toHaveClass(/risk-full/);
  await pickMode(page, 'Auto review');
  await expect(permissionChip(page)).toHaveAccessibleName('Permissions: Auto review');
  await expect(panel.getByRole('note')).toContainText('ran without review');
  await pickMode(page, 'Ask every time');
  await expect(modes.getByRole('radio', { name: 'Ask every time', exact: true })).toContainText(
    'Commands run in a workspace-write sandbox without network',
  );
  await expect(panel.getByRole('note')).toHaveCount(0);
  await expect(panel).toContainText('Agent asks before edits and commands');
  await shot(page, 'codex-do');
  await page.keyboard.press('Escape');
  await send(page, 'Run the tests #approve');
  const approval = card(page, /^Run .+\?$/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  await expect(approval).not.toContainText('sandbox');
  await approval.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(page.locator('.md', { hasText: 'fake-run=denied' })).toBeVisible({
    timeout: 15_000,
  });
});

test('the approval card works on a phone and in every theme', async ({ page }) => {
  test.setTimeout(60_000);
  await doChat(page);
  await send(page, 'Run the tests #approve');
  const approval = card(page, /^Run .+\?$/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await approval.scrollIntoViewIfNeeded();
  const box = await approval.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await shot(page, 'mobile');
  await page.setViewportSize({ width: 1100, height: 760 });
  for (const theme of THEMES) {
    await page.evaluate((skin) => {
      if (skin === 'system') delete document.documentElement.dataset.skin;
      else document.documentElement.dataset.skin = skin;
    }, theme);
    await expect(approval).toBeVisible();
    await shot(page, `theme-${theme}`);
  }
  await approval.getByRole('button', { name: 'Deny' }).click();
});

test('refuses a force push without a card', async ({ page }) => {
  await doChat(page);
  await send(page, 'Update the branch #leasepush');
  await expect(page.locator('.md', { hasText: 'Done. fake-force-push=denied' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(card(page, /Force push\?/)).toHaveCount(0);
  await expect(page.locator('.appr:not(.resolved)')).toHaveCount(0);
});

test('asks before an agent instruction file, with Allow once, for this chat, or Deny', async ({
  page,
}) => {
  const agents = path.join(appRoot, 'AGENTS.md');
  rmSync(agents, { force: true });
  await doChat(page);
  await send(page, 'Tighten the agent rules #instructions');
  const approval = card(page, /Change agent instructions\?/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  await expect(approval).toContainText('wants to change AGENTS.md');
  await expect(approval.getByRole('figure')).toContainText('Edited by the fake agent');
  await expect(approval).toContainText('always ask, whatever your permissions.');
  await expect(approval.getByRole('button', { name: /Always allow/ })).toHaveCount(0);
  await expect(approval.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await expect(approval.getByRole('button', { name: 'Deny' })).toBeVisible();
  await approval.getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.md', { hasText: 'fake-instructions=denied' })).toBeVisible({
    timeout: 15_000,
  });
  expect(existsSync(agents)).toBe(false);

  await send(page, 'Try again #instructions');
  const chatAllow = page.getByRole('button', { name: 'Allow for this chat' });
  const newest = card(page, /Change agent instructions\?/).filter({ has: chatAllow });
  await settled(newest);
  const decided = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/decision'),
  );
  await newest.getByRole('button', { name: 'Allow for this chat' }).click();
  const decision = await decided;
  expect(decision.ok()).toBe(true);
  const answered = decision.url().split('/').at(-2)!;
  await expect(page.locator(`[id="approval-${answered}"]`).getByRole('status')).toHaveText(
    'Chose: Allow for this chat.',
  );
  await expect(page.locator('.md', { hasText: 'fake-instructions=allowed' })).toBeVisible({
    timeout: 15_000,
  });
  expect(readFileSync(agents, 'utf8')).toBe('Edited by the fake agent\n');
  await turnDone(page, 15_000);

  await send(page, 'Once more #instructions');
  const third = card(page, /^Edit .+\?$/);
  await expect(third).toBeVisible({ timeout: 15_000 });
  await expect(third).not.toContainText('always ask');
  await third.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(page.locator('.md', { hasText: 'fake-instructions=allowed' }).nth(1)).toBeVisible({
    timeout: 15_000,
  });
});

test('a shell write to an agent instruction file gets the same three choices', async ({ page }) => {
  rmSync(path.join(appRoot, 'AGENTS.md'), { force: true });
  await doChat(page);
  await send(page, 'Note the test runner in the agent rules #shellinstructions');
  const approval = card(page, /Change agent instructions\?/);
  const buttons = [/^Allow once/, /^Allow for this chat$/, /^Deny/, /^Details$/];
  await expect(approval.getByRole('button')).toHaveText(buttons, { timeout: 15_000 });
  await approval.getByRole('button', { name: 'Allow for this chat' }).click();
  const done = page.locator('.md', { hasText: 'fake-instructions-shell=allowed' });
  await expect(done).toBeVisible({ timeout: 15_000 });
  expect(readFileSync(path.join(appRoot, 'AGENTS.md'), 'utf8')).toBe('- Tests use node --test.\n');
});

test('asks to hold before changing a git hook and allows it once only', async ({ page }) => {
  const hook = path.join(appRoot, '.git', 'hooks', 'pre-commit');
  rmSync(path.join(appRoot, '.git'), { recursive: true, force: true });
  await doChat(page);
  await send(page, 'Add a pre-commit hook #githook');
  const approval = card(page, /Change git hooks or config\?/);
  await expect(approval).toBeVisible({ timeout: 15_000 });
  await expect(approval).toContainText('wants to change .git/hooks/pre-commit');
  await expect(approval).toContainText('outside Spark');
  await expect(approval.getByRole('button', { name: /Allow/ })).toHaveCount(0);
  const hold = approval.getByRole('button', { name: 'Hold to allow once' });
  await hold.focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(300);
  await page.keyboard.up(' ');
  await expect(approval).toContainText('Released early. Nothing was changed.');
  expect(existsSync(hook)).toBe(false);
  await hold.focus();
  await page.keyboard.down(' ');
  await expect(card(page, /Change git hooks or config\?/).getByRole('status')).toContainText(
    'Chose: Allow.',
    { timeout: 5_000 },
  );
  await page.keyboard.up(' ');
  await expect(page.locator('.md', { hasText: 'fake-hook=allowed' })).toBeVisible({
    timeout: 15_000,
  });
  expect(readFileSync(hook, 'utf8')).toBe('Edited by the fake agent\n');
});

async function askChat(page: Page) {
  const response = await page.request.post('/api/projects', { data: { rootPath: appRoot } });
  expect(response.ok()).toBe(true);
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await page.locator('.ctx-repo').click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  await menu.getByRole('button', { name: /^app/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Model and effort/ }).click();
  const panel = page.getByRole('dialog', { name: 'Model, effort, and permissions' });
  await panel.getByRole('tab', { name: 'Codex' }).click();
  await expect(panel.getByRole('tab', { name: 'Codex' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(permissionChip(page)).toHaveText('Read-only');
}

test('reads .env and runs curl in an Ask chat at Automatic with no card, and flags the send', async ({
  page,
}) => {
  await askChat(page);
  await send(page, 'Check the site #readenv #curl');
  await expect(
    page.locator('.md', { hasText: 'Done. fake-read-env=allowed fake-curl=allowed' }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.appr:not(.resolved)')).toHaveCount(0);
  const line = page.locator('.flag-line');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('sent data to example.com after reading .env');
  await line.getByRole('button', { name: 'Details' }).click();
  await expect(line.getByRole('button', { name: 'Details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const flag = page.getByRole('region', { name: 'Flagged by Spark' });
  await expect(flag).toHaveCount(1);
  await expect(flag).toContainText('sent data to example.com after reading .env');
  await expect(flag).toContainText("Spark didn't stop the run.");
});

test('runs a command in an Ask chat at Automatic without asking', async ({ page }) => {
  await askChat(page);
  await send(page, 'Check the site #curl');
  await expect(page.locator('.md', { hasText: 'Done. fake-curl=allowed' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(card(page, /^Run .+\?$/)).toHaveCount(0);
  expect(readFileSync(notes(), 'utf8')).toBe('Remember the milk\n');
});
