import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { decorateLatestRun } from './home-seed.ts';
import { asPairedPhone } from './paired-phone.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';

const SHOTS = process.env.SPARK_SHOTS ?? '';
const PROMPT = 'What would you like to work on?';

const PAYLOAD = { command: null, cwd: null, paths: [], diffs: [], truncated: false };

let root = '';

test.beforeAll(() => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-today-')));
  writeFileSync(path.join(root, 'README.md'), '# Today fixture\n');
  writeFileSync(path.join(root, 'CLAUDE.md'), 'Run the tests before you finish.\n');
  mkdirSync(path.join(root, '.claude', 'commands'), { recursive: true });
  writeFileSync(path.join(root, '.claude', 'commands', 'ship.md'), 'Ship the change.\n');
});

test.afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const recent = (page: Page) => page.getByRole('region', { name: 'Recent chats' });
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });

async function newChat(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await expect(composer(page)).toBeFocused();
}

async function keepAndOpenPr(conversationId: string) {
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM runs WHERE conversation_id = $1 LIMIT 1',
      [conversationId],
    );
    const runId = rows[0]!.id;
    await db.query(
      `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash,
         options, status, decision_option_id, scope, decided_by, decided_at)
       VALUES ($1, $2, $3, 'accept', 'Keep these changes?', $4, 'hash', '[]', 'allowed',
         'keep', 'once', 'user', now())`,
      [randomUUID(), runId, `checkpoint:accept:${randomUUID()}`, JSON.stringify(PAYLOAD)],
    );
    const taskId = randomUUID();
    await db.query('INSERT INTO tasks (id, conversation_id, title) VALUES ($1, $2, $3)', [
      taskId,
      conversationId,
      'Login fix',
    ]);
    await db.query(
      `INSERT INTO task_ships (task_id, root_path, branch, pr_url, pr_number)
       VALUES ($1, $2, 'spark/login', 'https://github.com/o/r/pull/9', 9)`,
      [taskId, root],
    );
  } finally {
    await db.end();
  }
}

async function seedDay() {
  const [login, docs] = await seedChats([
    { title: 'Fix the login bug', run: { status: 'succeeded' } },
    { title: 'Update the docs', run: { status: 'succeeded' } },
  ]);
  await decorateLatestRun(login!, { provider: 'claude', costUsd: 0.42 });
  await decorateLatestRun(docs!, { provider: 'claude', costUsd: 0.08 });
  await keepAndOpenPr(login!);
}

async function within(page: Page, target: Locator, frame: Locator) {
  const box = await target.boundingBox();
  const bounds = await frame.boundingBox();
  expect(box).not.toBeNull();
  expect(bounds).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(bounds!.y);
  expect(box!.y + box!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height + 1);
}

async function linkProject(page: Page) {
  await page.locator('.ctx-repo').click();
  const menu = page.getByRole('dialog', { name: 'Camp folders' });
  await menu.getByRole('button', { name: new RegExp(`^${path.basename(root)}`) }).click();
  await page.keyboard.press('Escape');
  const camp = page.getByRole('button', { name: 'Camp folders: ' + path.basename(root) });
  await expect(camp).toBeVisible();
  return camp;
}

test('a first draft focuses the composer without an empty recent list', async ({ page }) => {
  await newChat(page);
  await expect(page.getByRole('heading', { name: PROMPT })).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
});

test('recent chats open directly without repeating Today metrics', async ({ page }) => {
  await seedDay();
  await newChat(page);
  const chats = recent(page);
  await expect(chats.getByRole('button')).toHaveCount(2);
  await expect(chats).not.toContainText('spent');
  await expect(chats).not.toContainText('1 kept');
  await chats.getByRole('button', { name: /Fix the login bug/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fix the login bug' })).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
});

test('fits a laptop screen with a linked camp, recent chats and the composer', async ({ page }) => {
  await seedDay();
  const linked = await page.request.post('/api/projects', { data: { rootPath: root } });
  expect(linked.ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await newChat(page);
  const camp = await linkProject(page);
  await expect(recent(page).getByRole('button', { name: /Update the docs/ })).toBeVisible();
  await within(page, recent(page), page.locator('body'));
  await within(page, camp, page.locator('body'));
  await within(page, composer(page), page.locator('body'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'today-laptop.png') });
});

test('shows only the three most recent chats on a phone', async ({ page }) => {
  await seedChats([
    { title: 'Oldest chat', run: { status: 'succeeded' }, minutesAgo: 40 },
    { title: 'Older chat', run: { status: 'succeeded' }, minutesAgo: 30 },
    { title: 'Middle chat', run: { status: 'succeeded' }, minutesAgo: 20 },
    { title: 'Newest chat', run: { status: 'failed', error: 'Boom' }, minutesAgo: 10 },
  ]);
  await newChat(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.app.drawer')).toHaveCount(0);
  await expect(recent(page).getByRole('button')).toHaveText([
    'Newest chat',
    'Middle chat',
    'Older chat',
  ]);
  await within(page, recent(page), page.locator('body'));
  await within(page, composer(page), page.locator('body'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'today-phone.png') });
});

test('a titled empty chat keeps its heading, greeting, today totals and project kit', async ({
  page,
}) => {
  await seedDay();
  const response = await page.request.post('/api/projects', { data: { rootPath: root } });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const title = 'PR #9: Login fix';
  const [id] = await seedChats([{ title, projectIds: [project.id] }]);
  const db = openTestDb();
  try {
    await db.query('DELETE FROM messages WHERE conversation_id = $1', [id]);
  } finally {
    await db.end();
  }
  await asPairedPhone(page);
  await page.goto(`/?chat=${id}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /^(Good (morning|afternoon|evening)|Working late), Test$/ }),
  ).toBeVisible();
  await expect(page.getByText('What should we work on?')).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: /gives the agents$/ })
      .getByRole('button')
      .first(),
  ).toBeVisible();
  const today = page.getByRole('region', { name: 'Today so far' });
  await expect(today.getByRole('list', { name: 'Today in numbers' })).toHaveText(
    /2 chats\s*1 change kept\s*1 PR\s*\$0\.50 spent/,
  );
  const chats = today.getByRole('list', { name: 'Chats from today' });
  await expect(chats.getByRole('button')).toHaveCount(2);
  await expect(chats.getByRole('button', { name: /Fix the login bug/ })).toContainText(
    '1 kept · 1 PR',
  );
});
