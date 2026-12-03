import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './rail-menu.ts';
import { STUB_URL } from './ticket-seed.ts';

const SHOTS = process.env.SPARK_SHOTS ?? '';
let base = '';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async () => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-cloud-chats-')));
  await fetch(`${STUB_URL}/hosted-test/reset`);
  await resetTestDatabase({ onboarded: true });
});

test.afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function folder(name: string, origin: string | null): string {
  const root = path.join(base, name);
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  if (origin) execFileSync('git', ['-C', root, 'remote', 'add', 'origin', origin]);
  return root;
}

async function addProject(page: Page, root: string) {
  const response = await page.request.post('/api/projects', { data: { rootPath: root } });
  expect(response.ok()).toBe(true);
}

async function hostedSection(page: Page) {
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Hosted Spark' }).click();
  return page.getByRole('dialog', { name: 'Hosted Spark' });
}

async function connect(page: Page) {
  const settings = await hostedSection(page);
  await settings.getByRole('textbox', { name: 'Hosted Spark address' }).fill(STUB_URL);
  const popup = page.waitForEvent('popup');
  await settings.getByRole('button', { name: 'Connect' }).click();
  await (await popup).close();
  const card = settings.getByRole('region', { name: 'Team Spark' });
  await expect(card.getByText('Connected', { exact: true })).toBeVisible();
  return { settings, card };
}

async function newChatIn(page: Page, root: string) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await page.locator('.ctx-repo').first().click();
  const menu = page.getByRole('dialog', { name: 'Project folders' });
  await menu.getByRole('button', { name: new RegExp(`^${path.basename(root)}`) }).click();
  await page.keyboard.press('Escape');
}

const runsOn = (page: Page) => page.getByRole('button', { name: /^Runs on / });

test('Settings connects a hosted Spark through the browser, signs out and removes it', async ({
  page,
}) => {
  await page.goto('/');
  const { settings, card } = await connect(page);
  await expect(card.getByText('maya@example.com · member')).toBeVisible();
  await expect(card.getByText('acme/web')).toBeVisible();
  const scan = await new AxeBuilder({ page }).include('.hs-section').analyze();
  expect(scan.violations).toEqual([]);
  if (SHOTS) await settings.screenshot({ path: `${SHOTS}/cloud-settings.png` });

  await card.getByRole('button', { name: 'Sign out' }).click();
  await expect(card.getByText('Signed out', { exact: true })).toBeVisible();
  const state = (await (await fetch(`${STUB_URL}/hosted-test/state`)).json()) as {
    tokens: number;
    revoked: number;
  };
  expect(state).toMatchObject({ tokens: 0, revoked: 1 });

  await card.getByRole('button', { name: 'Remove Team Spark' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove Team Spark?' });
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(settings.getByRole('region', { name: 'Team Spark' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Connect' })).toBeVisible();
});

test('Runs on shows only with a hosted Spark and explains a project it can’t take', async ({
  page,
}) => {
  await page.goto('/');
  const offered = folder('web', 'git@github.com:acme/web.git');
  const local = folder('notes', null);
  await addProject(page, offered);
  await addProject(page, local);
  await newChatIn(page, local);
  await expect(runsOn(page)).toHaveCount(0);

  await connect(page);
  await page.keyboard.press('Escape');
  await expect(runsOn(page)).toHaveText(/Runs on This Mac/);
  await runsOn(page).click();
  const menu = page.getByRole('menu', { name: 'Runs on' });
  const cloud = menu.getByRole('menuitemradio', { name: /Cloud · Team Spark/ });
  await expect(cloud).toHaveAttribute('aria-disabled', 'true');
  await expect(cloud).toContainText('notes has no origin remote');
  await cloud.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitemradio', { name: /This Mac/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(runsOn(page)).toBeFocused();
});

test('a cloud chat starts on the hosted Spark, follows up, answers a card and stops', async ({
  page,
}) => {
  await page.goto('/');
  const offered = folder('web', 'https://github.com/acme/web.git');
  await addProject(page, offered);
  await connect(page);
  await page.keyboard.press('Escape');
  await newChatIn(page, offered);

  await runsOn(page).click();
  const menu = page.getByRole('menu', { name: 'Runs on' });
  const cloud = menu.getByRole('menuitemradio', { name: /Cloud · Team Spark/ });
  await expect(cloud).toContainText('Keeps going when this Mac sleeps');
  await cloud.focus();
  await page.keyboard.press('Enter');
  await expect(runsOn(page)).toHaveText(/Runs on Cloud · Team Spark/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cloud-new-chat.png` });

  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Fix the settings page title');
  await input.press('Enter');

  const view = page.getByRole('main', { name: /^Cloud chat: Fix the settings page title/ });
  await expect(view).toBeVisible();
  await expect(view.getByText('Cloud · Team Spark').first()).toBeVisible();
  await expect(view.getByText('Working in the cloud')).toBeVisible();
  const rows = page.getByRole('list', { name: 'Cloud chats' });
  await expect(rows.getByRole('button', { name: /Fix the settings page title/ })).toBeVisible();

  const state = (await (await fetch(`${STUB_URL}/hosted-test/state`)).json()) as {
    chats: { id: string }[];
  };
  const chatId = state.chats[0]!.id;
  await fetch(`${STUB_URL}/hosted-test/reply/${chatId}`, {
    method: 'POST',
    body: JSON.stringify({ text: 'The title now reads Settings.' }),
  });
  await expect(view.getByText('The title now reads Settings.')).toBeVisible({ timeout: 25_000 });

  const reply = view.getByRole('textbox', { name: 'Message to the cloud run' });
  await reply.fill('Also check the tab order');
  await reply.press('Enter');
  await expect(view.getByText('Also check the tab order')).toBeVisible();

  await fetch(`${STUB_URL}/hosted-test/card/${chatId}`, { method: 'POST', body: '{}' });
  const cards = view.getByRole('list', { name: 'Waiting cards' });
  await expect(cards.getByText('Run pnpm test')).toBeVisible({ timeout: 10_000 });
  const scan = await new AxeBuilder({ page }).include('.cloud-chat').analyze();
  expect(scan.violations).toEqual([]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cloud-running.png` });
  await cards.getByRole('button', { name: /Deny/ }).click();
  await expect(cards.getByText('Run pnpm test')).toHaveCount(0);

  await view.getByRole('button', { name: /^Stop/ }).click();
  await expect(view.getByText('Working in the cloud')).toHaveCount(0);
  const after = (await (await fetch(`${STUB_URL}/hosted-test/state`)).json()) as {
    chats: { stopped: boolean; cards: unknown[] }[];
  };
  expect(after.chats[0]).toMatchObject({ stopped: true, cards: [] });

  const local = await page.request.get('/api/conversations');
  expect(JSON.stringify(await local.json())).not.toContain(chatId);
});

test('a cloud chat stays listed after signing out and says how to see it again', async ({
  page,
}) => {
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Summarise the open issues');
  await input.press('Enter');
  await expect(page.getByRole('main', { name: /^Cloud chat: / })).toBeVisible();

  const settings = await hostedSection(page);
  const card = settings.getByRole('region', { name: 'Team Spark' });
  await card.getByRole('button', { name: 'Sign out' }).click();
  await expect(card.getByText('Signed out', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.reload();
  const rows = page.getByRole('list', { name: 'Cloud chats' });
  await rows.getByRole('button', { name: /Summarise the open issues/ }).click();
  const view = page.getByRole('main', { name: /^Cloud chat: Summarise the open issues/ });
  await expect(view.getByText('Sign in to Team Spark to see this chat.')).toBeVisible();
  await expect(view.getByRole('textbox', { name: 'Message to the cloud run' })).toHaveCount(0);
});

test('removing the chosen hosted Spark sends the new chat to this Mac', async ({ page }) => {
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
  await expect(runsOn(page)).toHaveText(/Runs on Cloud · Team Spark/);

  const settings = await hostedSection(page);
  await settings
    .getByRole('region', { name: 'Team Spark' })
    .getByRole('button', { name: 'Remove Team Spark' })
    .click();
  await page
    .getByRole('alertdialog', { name: 'Remove Team Spark?' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(settings.getByRole('region', { name: 'Team Spark' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(runsOn(page)).toHaveCount(0);
  await expect(
    page.getByText('That hosted Spark can’t take this chat now, so it runs on this Mac.'),
  ).toBeVisible();

  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Stay on this Mac');
  await input.press('Enter');
  await expect(page.getByText('Stay on this Mac').first()).toBeVisible();
  await expect(page.getByRole('main', { name: /^Cloud chat: / })).toHaveCount(0);
  const cloud = (await (await page.request.get('/api/cloud-chats')).json()) as {
    chats: unknown[];
  };
  expect(cloud.chats).toEqual([]);
});

test('the Runs on menu opens at its chip and stays inside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const menu = page.getByRole('menu', { name: 'Runs on' });
  for (const width of [1440, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await runsOn(page).click();
    await expect(menu.getByRole('menuitemradio', { name: /Cloud · Team Spark/ })).toContainText(
      'Keeps going',
    );
    const chip = (await runsOn(page).boundingBox())!;
    if (width === 1440) {
      await expect
        .poll(async () => Math.abs((await menu.boundingBox())!.x - chip.x))
        .toBeLessThanOrEqual(4);
    }
    await page.waitForTimeout(300);
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 16);
    expect(box.y + box.height).toBeLessThanOrEqual(chip.y);
    if (SHOTS) {
      await page.screenshot({
        path: `${SHOTS}/cloud-runs-on-menu${width === 1440 ? '' : '-narrow'}.png`,
      });
    }
    await page.keyboard.press('Escape');
    await expect(runsOn(page)).toBeFocused();
  }
});

test('a start that fails on the way is sent again with the same ids, one at a time', async ({
  page,
}) => {
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
  const bodies: { id: string; messageId: string }[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON() as { id: string; messageId: string });
    if (bodies.length > 1) return route.fallback();
    await held;
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Tidy the readme');
  await input.press('Enter');
  await expect.poll(() => bodies.length).toBe(1);
  await input.fill('A second message');
  await input.press('Enter');
  await expect(input).toHaveValue('A second message');
  await input.fill('');
  release();
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await expect(input).toHaveValue('Tidy the readme');
  expect(bodies).toHaveLength(1);
  await input.press('Enter');
  await expect(page.getByRole('main', { name: /^Cloud chat: Tidy the readme/ })).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({ id: bodies[0]!.id, messageId: bodies[0]!.messageId });
});

test('a cloud reply being written survives the chat going out of reach', async ({ page }) => {
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Check the links');
  await input.press('Enter');
  const view = page.getByRole('main', { name: /^Cloud chat: Check the links/ });
  const reply = view.getByRole('textbox', { name: 'Message to the cloud run' });
  await reply.fill('Half a thought');

  const settings = await hostedSection(page);
  const card = settings.getByRole('region', { name: 'Team Spark' });
  await card.getByRole('button', { name: 'Sign out' }).click();
  await expect(card.getByText('Signed out', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page
    .getByRole('list', { name: 'Cloud chats' })
    .getByRole('button', { name: /Check the links/ })
    .click();
  await expect(view.getByText('Sign in to Team Spark to see this chat.')).toBeVisible({
    timeout: 25_000,
  });
  await expect(reply).toHaveCount(0);

  const again = await hostedSection(page);
  const popup = page.waitForEvent('popup');
  await again
    .getByRole('region', { name: 'Team Spark' })
    .getByRole('button', { name: 'Sign in again' })
    .click();
  await (await popup).close();
  await expect(
    again.getByRole('region', { name: 'Team Spark' }).getByText('Connected', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reply).toHaveValue('Half a thought', { timeout: 25_000 });
});

async function chooseCloud(page: Page) {
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
}

test('a start whose answer was lost and then refused opens the one chat it made', async ({
  page,
}) => {
  await chooseCloud(page);
  const ids: string[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    ids.push((route.request().postDataJSON() as { id: string }).id);
    if (ids.length === 1) {
      await route.fetch();
      return route.abort('failed');
    }
    if (ids.length === 2) {
      return route.fulfill({ status: 400, json: { error: 'Team Spark can’t take it now.' } });
    }
    return route.fallback();
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Lost on the way');
  await input.press('Enter');
  await expect.poll(() => ids.length).toBe(1);
  await expect(input).toHaveValue('Lost on the way');
  await input.press('Enter');
  await expect(page.getByRole('main', { name: /^Cloud chat: Lost on the way/ })).toBeVisible();
  expect(new Set(ids).size).toBe(1);
  const cloud = (await (await page.request.get('/api/cloud-chats')).json()) as {
    chats: unknown[];
  };
  expect(cloud.chats).toHaveLength(1);
});

test('a follow-up whose answer was lost keeps its id through a refusal until it goes', async ({
  page,
}) => {
  await chooseCloud(page);
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Start here');
  await input.press('Enter');
  const view = page.getByRole('main', { name: /^Cloud chat: Start here/ });
  const reply = view.getByRole('textbox', { name: 'Message to the cloud run' });
  await expect(reply).toBeVisible();
  const messageIds: string[] = [];
  await page.route('**/api/cloud-chats/*/messages', async (route) => {
    messageIds.push((route.request().postDataJSON() as { messageId: string }).messageId);
    if (messageIds.length === 1) {
      await route.fetch();
      return route.abort('failed');
    }
    if (messageIds.length === 2) {
      return route.fulfill({ status: 409, json: { error: 'Sign in to Team Spark again.' } });
    }
    return route.fallback();
  });
  await reply.fill('One more thing');
  await reply.press('Enter');
  await expect(view.getByText(/Could not send your message/)).toBeVisible();
  await expect(reply).toHaveValue('One more thing');
  await reply.press('Enter');
  await expect(view.getByText(/Sign in to Team Spark again/)).toBeVisible();
  expect(messageIds).toEqual([messageIds[0], messageIds[0]]);
  await reply.press('Enter');
  await expect(reply).toHaveValue('');
  expect(messageIds).toEqual([messageIds[0], messageIds[0], messageIds[0]]);
});
