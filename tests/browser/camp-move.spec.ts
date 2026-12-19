import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { seedCampConversation, seedChats } from './sidebar-seed.ts';

const SHOTS = process.env.CAMP_MOVE_SHOTS ?? '';
const CHAT = 'Add Apple Pay to checkout';
const REPLY = [
  'Apple Pay is in on the checkout page.',
  '',
  "The receipts email and the refund page each ship on their own, with their own pull requests. That's camp work.",
  '',
  'Move to a camp: in storefront, the `receipts` email and refund page can become threads with their own pull requests.',
].join('\n');

let base = '';
let store = '';
let infra = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-camp-move-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function addCamp(page: Page, name: string): Promise<string> {
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), name);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

async function reply(chatId: string, content: string): Promise<void> {
  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO messages (id, conversation_id, role, content, run_id, final_reply)
       SELECT $1, $2, 'assistant', $3, r.id, $3 FROM runs r WHERE r.conversation_id = $2`,
      [randomUUID(), chatId, content],
    );
  } finally {
    await db.end();
  }
}

const offer = (page: Page) => page.getByRole('region', { name: 'Move to a camp?' });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  store = await addCamp(page, 'storefront');
  infra = await addCamp(page, 'infra');
  const [lead, chat] = await seedChats([
    { title: 'Checkout rewrite', projectIds: [store], run: { status: 'succeeded' } },
    { title: CHAT, run: { status: 'succeeded' } },
  ]);
  await seedCampConversation(store, lead!);
  await reply(chat!, REPLY);
  await openChats(page);
  await sidebar(page).getByRole('listitem').filter({ hasText: CHAT }).click();
});

test('the agent offers a move, the user picks the named camp by keyboard, and Undo puts it back', async ({
  page,
}) => {
  const line = offer(page);
  await expect(line).toBeVisible();
  await expect(line).toContainText('Suggested by the agent');
  await expect(line).toContainText('This chat keeps its history. In storefront');
  await expect(line.locator('p code')).toHaveText('receipts');
  await expect(line).not.toContainText('`');
  await expect(page.getByText("That's camp work.")).toBeVisible();
  await expect(page.locator('.col').getByText('Move to a camp:')).toHaveCount(0);
  const picker = line.getByRole('button', { name: /(^Choose a camp|, camp)$/ });
  await expect(picker).toHaveText('storefront');
  await shot(page, 'offer');

  await picker.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Camp' });
  await expect(menu.getByRole('menuitemradio', { name: /storefront/ })).toBeFocused();
  await expect(menu.getByRole('menuitemradio', { name: /infra/ })).toContainText(
    'no camp conversation yet',
  );
  await expect(menu.getByRole('menuitem', { name: /New camp…/ })).toBeVisible();
  await shot(page, 'picker');
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await picker.click();
  await expect(menu).toBeVisible();
  await picker.click();
  await expect(menu).toHaveCount(0);
  await expect(picker).toHaveAttribute('aria-expanded', 'false');

  await line.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(toast(page, 'Moved to storefront as a thread')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(
    page.getByRole('note').filter({ hasText: 'Moved to storefront by you' }),
  ).toBeVisible();
  await expect(page.locator('.ctxbar')).toContainText('storefront');
  await expect(page.locator('section[data-turn]').last()).toBeFocused();
  await shot(page, 'moved');

  await toast(page, 'Moved to storefront').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Moved to storefront' })).toHaveCount(0);
  await expect(offer(page)).toBeVisible();
});

test('a camp with no camp conversation gets the moved chat as its camp conversation', async ({
  page,
}) => {
  const line = offer(page);
  await line.getByRole('button', { name: /(^Choose a camp|, camp)$/ }).click();
  await page
    .getByRole('menu', { name: 'Camp' })
    .getByRole('menuitemradio', { name: /infra/ })
    .click();
  await line.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(toast(page, 'Moved to infra as its camp conversation')).toBeVisible();
  const projects = await page.request.get('/api/projects');
  const infraCamp = ((await projects.json()) as { id: string; campConversationId: string }[]).find(
    (project) => project.id === infra,
  );
  expect(infraCamp?.campConversationId).not.toBeNull();
});

test('Not now hides the line for good and the ··· menu still moves the chat', async ({ page }) => {
  await offer(page).getByRole('button', { name: 'Not now' }).click();
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await openChats(page);
  await sidebar(page).getByRole('listitem').filter({ hasText: CHAT }).click();
  await expect(page.getByText('Apple Pay is in on the checkout page.')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page
    .getByRole('menu', { name: 'Chat actions' })
    .getByRole('menuitem', { name: 'Move to camp' })
    .click();
  const move = page.getByRole('menu', { name: 'Move to camp' });
  await expect(move.getByRole('menuitemradio').first()).toBeFocused();
  await shot(page, 'menu');
  await move.getByRole('menuitemradio', { name: /storefront/ }).click();
  await expect(toast(page, 'Moved to storefront as a thread')).toBeVisible();
  await expect(page.locator('.ctxbar')).toContainText('storefront');
});

test('with no camp named, the picker starts empty and Move waits for a pick', async ({ page }) => {
  const db = openTestDb();
  try {
    await db.query(`UPDATE messages SET content = $1, final_reply = $1 WHERE role = 'assistant'`, [
      'Two pieces ship on their own.\n\nMove to a camp: they ship separately.',
    ]);
  } finally {
    await db.end();
  }
  await page.reload();
  await openChats(page);
  await sidebar(page).getByRole('listitem').filter({ hasText: CHAT }).click();
  const line = offer(page);
  await expect(line).toContainText('They ship separately.');
  await expect(line.getByRole('button', { name: /(^Choose a camp|, camp)$/ })).toHaveText(
    'Choose a camp',
  );
  await expect(line.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
  await line.getByRole('button', { name: /(^Choose a camp|, camp)$/ }).click();
  await page
    .getByRole('menu', { name: 'Camp' })
    .getByRole('menuitemradio', { name: /infra/ })
    .click();
  await expect(line.getByRole('button', { name: 'Move', exact: true })).toBeEnabled();
});

test('the ··· Move to camp menu keeps each camp name readable in a narrow window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 700 });
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page.getByRole('menuitem', { name: 'Move to camp' }).click();
  const move = page.getByRole('menu', { name: 'Move to camp' });
  const infraItem = move.getByRole('menuitemradio', { name: /infra/ });
  await expect(infraItem).toContainText('no camp conversation yet');
  await expect(
    move.getByRole('menuitemradio', { name: 'infra, no camp conversation yet', exact: true }),
  ).toHaveCount(1);
  const menuBox = (await move.boundingBox())!;
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(820);
  for (const name of ['storefront', 'infra']) {
    const item = move.getByRole('menuitemradio', { name: new RegExp(name) });
    const text = item.getByText(name, { exact: true });
    expect((await text.boundingBox())!.width).toBeGreaterThan(40);
    expect(await text.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  }
  const label = (await infraItem.getByText('infra', { exact: true }).boundingBox())!;
  const detail = (await infraItem.getByText('no camp conversation yet').boundingBox())!;
  expect(detail.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
  await shot(page, 'menu-narrow');
});

test('the Chat actions menu takes Home and End, ArrowRight opens Move to camp, and Esc returns to Chat actions', async ({
  page,
}) => {
  await expect(page.locator('.chat-title')).toHaveText(CHAT);
  await expect(page.getByText('Apple Pay is in on the checkout page.')).toBeVisible();
  const actions = page.getByRole('button', { name: /^Chat actions/ });
  await actions.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Chat actions' });
  const items = menu.locator('[role="menuitem"], [role="menuitemcheckbox"]');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();

  await menu.getByRole('menuitem', { name: 'Move to camp' }).focus();
  await page.keyboard.press('Enter');
  const move = page.getByRole('menu', { name: 'Move to camp' });
  await expect(move.getByRole('menuitemradio').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(move).toHaveCount(0);
  await expect(actions).toBeFocused();

  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Move to camp' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(move.getByRole('menuitemradio').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();
});
