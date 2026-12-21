import { expect, test, type Page } from '@playwright/test';
import { chooseCloud, connect, runsOn, startCloudChat } from './cloud-chats-support.ts';
import { openChats } from './navigation.ts';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { STUB_URL } from './ticket-seed.ts';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async () => {
  await fetch(`${STUB_URL}/hosted-test/reset`);
  await resetTestDatabase({ onboarded: true });
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const cloudRow = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Cloud chats' }).getByRole('button', { name: new RegExp(title) });

test('a working cloud chat offers both Send and Stop', async ({ page }) => {
  const view = await startCloudChat(page, 'Keep working');
  await expect(view.getByRole('button', { name: /^Stop/ })).toBeVisible();
  const send = view.getByRole('button', { name: 'Send', exact: true });
  await expect(send).toBeDisabled();
  await view.getByRole('textbox', { name: 'Message to the cloud run' }).fill('And the footer');
  await send.click();
  await expect(view.getByText('And the footer')).toBeVisible();
});

test('an archived cloud chat stands in History without the empty line', async ({ page }) => {
  const view = await startCloudChat(page, 'Put away');
  await view.getByRole('button', { name: 'Options for Put away' }).click();
  await page.getByRole('menuitem', { name: 'Archive on this Mac' }).click();
  await sidebar(page)
    .getByRole('button', { name: /History/ })
    .click();
  await expect(cloudRow(page, 'Put away')).toBeVisible();
  await expect(sidebar(page).getByText(/Nothing archived/)).toHaveCount(0);
  await sidebar(page).getByRole('searchbox').fill('Put');
  await expect(cloudRow(page, 'Put away')).toBeVisible();
  await expect(sidebar(page).getByText(/No archived chats match/)).toHaveCount(0);
});

test('deleting the local chat behind an open cloud chat keeps the cloud chat', async ({ page }) => {
  await seedChats([{ title: 'Local behind' }]);
  await startCloudChat(page, 'Stay open');
  await sidebar(page).getByRole('listitem').filter({ hasText: 'Local behind' }).click();
  await cloudRow(page, 'Stay open').click();
  const view = page.getByRole('main', { name: /^Cloud chat: Stay open/ });
  await expect(view).toBeVisible();
  const local = sidebar(page).getByRole('listitem').filter({ hasText: 'Local behind' });
  await local.hover();
  await sidebar(page).getByRole('button', { name: 'Options for Local behind' }).click();
  await page
    .getByRole('menu', { name: 'Options for Local behind' })
    .getByRole('menuitem', { name: 'Delete' })
    .click();
  await page.getByRole('menuitem', { name: 'Confirm delete' }).click();
  await expect(local).toHaveCount(0);
  await expect(view).toBeVisible();
});

test('opening a cloud chat from the sidebar drawer closes the drawer', async ({ page }) => {
  await startCloudChat(page, 'From the drawer');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(sidebar(page)).toBeInViewport();
  await cloudRow(page, 'From the drawer').click();
  await expect(sidebar(page)).not.toBeInViewport();
  await expect(page.getByRole('main', { name: /^Cloud chat: From the drawer/ })).toBeVisible();
});

test('a changed message first opens the chat a lost start already made', async ({ page }) => {
  await chooseCloud(page);
  const bodies: { id: string; task: string }[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON() as { id: string; task: string });
    if (bodies.length > 1) return route.fallback();
    await route.fetch();
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await input.fill('Something else');
  await input.press('Enter');
  await expect(
    page.getByRole('main', { name: /^Cloud chat: Write the release notes/ }),
  ).toBeVisible();
  expect(bodies.map((body) => body.task)).toEqual(['Write the release notes']);
  await expect(cloudRow(page, 'Write the release notes')).toHaveCount(1);
});

test('a changed message goes out when the earlier start never reached Spark', async ({ page }) => {
  await chooseCloud(page);
  const bodies: { id: string; task: string; connectionId: string }[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(
      route.request().postDataJSON() as { id: string; task: string; connectionId: string },
    );
    if (bodies.length > 1) return route.fallback();
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await input.fill('Something else');
  await input.press('Enter');
  await expect(page.getByRole('main', { name: /^Cloud chat: Something else/ })).toBeVisible();
  expect(bodies.map((body) => body.task)).toEqual(['Write the release notes', 'Something else']);
  expect(bodies[1]!.id).not.toBe(bodies[0]!.id);
  await expect(page.getByRole('list', { name: 'Cloud chats' }).getByRole('button')).toHaveCount(1);
  const late = await page.request.post('/api/cloud-chats', {
    data: {
      id: bodies[0]!.id,
      messageId: bodies[1]!.id,
      connectionId: bodies[1]!.connectionId,
      projectId: null,
      task: 'Write the release notes',
    },
  });
  expect(late.status()).toBe(400);
});

test('a changed message is not sent while the earlier start is still unknown', async ({ page }) => {
  await chooseCloud(page);
  const tasks: string[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    tasks.push((route.request().postDataJSON() as { task: string }).task);
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  await page.route('**/api/cloud-chats/*/settle', (route) =>
    route.fulfill({ status: 502, json: { error: 'The connection dropped.' } }),
  );
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await input.fill('Something else');
  await input.press('Enter');
  await expect(page.getByText(/couldn’t tell whether your earlier message/).first()).toBeVisible();
  expect(tasks).toEqual(['Write the release notes']);
});

test('a refusal that never reached the start keeps its ids for the next try', async ({ page }) => {
  await chooseCloud(page);
  const ids: string[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    ids.push((route.request().postDataJSON() as { id: string }).id);
    if (ids.length === 1) {
      await route.fetch();
      return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
    }
    if (ids.length === 2) return route.fulfill({ status: 403, json: { error: 'Not allowed.' } });
    return route.fallback();
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await input.press('Enter');
  await expect(page.getByText('Not allowed.').first()).toBeVisible();
  await input.press('Enter');
  await expect(
    page.getByRole('main', { name: /^Cloud chat: Write the release notes/ }),
  ).toBeVisible();
  expect(new Set(ids).size).toBe(1);
  await expect(cloudRow(page, 'Write the release notes')).toHaveCount(1);
});

test('choosing This Mac after a lost cloud start opens that cloud chat, not a local run', async ({
  page,
}) => {
  await chooseCloud(page);
  let posts = 0;
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts += 1;
    await route.fetch();
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  const localSends: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/api\/conversations\/[^/]+\/(messages|queue)$/.test(request.url())
    ) {
      localSends.push(request.url());
    }
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /This Mac/ })
    .click();
  await input.fill('Write the release notes');
  await input.press('Enter');
  await expect(
    page.getByRole('main', { name: /^Cloud chat: Write the release notes/ }),
  ).toBeVisible();
  expect(posts).toBe(1);
  expect(localSends).toEqual([]);
  await expect(cloudRow(page, 'Write the release notes')).toHaveCount(1);
});

test('two quick sends after a lost start make one cloud chat, not two', async ({ page }) => {
  await chooseCloud(page);
  const tasks: string[] = [];
  let holding = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() === 'POST') {
      tasks.push((route.request().postDataJSON() as { task: string }).task);
      if (tasks.length === 1) {
        return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
      }
      return route.fallback();
    }
    if (holding) await held;
    return route.fallback();
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('First try');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  holding = true;
  await input.fill('Second try');
  await input.press('Enter');
  await input.fill('Third try');
  await input.press('Enter');
  release();
  await expect(page.getByRole('main', { name: /^Cloud chat: / })).toBeVisible();
  expect(tasks).toHaveLength(2);
  await expect(page.getByRole('list', { name: 'Cloud chats' }).getByRole('button')).toHaveCount(1);
});

test('a start whose answer was lost keeps its ids across switching chats', async ({ page }) => {
  await seedChats([{ title: 'First draft' }, { title: 'Second chat' }]);
  await page.goto('/');
  await connect(page);
  await page.keyboard.press('Escape');
  await openChats(page);
  await sidebar(page).getByText('First draft').click();
  await runsOn(page).click();
  await page
    .getByRole('menu', { name: 'Runs on' })
    .getByRole('menuitemradio', { name: /Cloud · Team Spark/ })
    .click();
  const bodies: { id: string; messageId: string }[] = [];
  await page.route('**/api/cloud-chats', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON() as { id: string; messageId: string });
    if (bodies.length > 1) return route.fallback();
    await route.fetch();
    return route.fulfill({ status: 502, json: { error: 'The connection dropped.' } });
  });
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Tidy the readme');
  await input.press('Enter');
  await expect(page.getByText('The connection dropped.').first()).toBeVisible();
  await sidebar(page).getByText('Second chat').click();
  await expect(page.locator('.chat-title')).toHaveText('Second chat');
  await sidebar(page).getByText('First draft').click();
  await expect(input).toHaveValue('Tidy the readme');
  await input.press('Enter');
  await expect(page.getByRole('main', { name: /^Cloud chat: Tidy the readme/ })).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({ id: bodies[0]!.id, messageId: bodies[0]!.messageId });
  await expect(cloudRow(page, 'Tidy the readme')).toHaveCount(1);
});

test('opening a cloud chat from Lookout selects only the cloud conversation', async ({ page }) => {
  await seedChats([{ title: 'Local behind' }]);
  const view = await startCloudChat(page, 'Stay open');
  await sidebar(page).locator('.row-open').filter({ hasText: 'Local behind' }).click();
  await sidebar(page).locator('.lookout-row').click();
  await expect(page.getByRole('main', { name: 'Lookout' })).toBeVisible();
  const cloud = cloudRow(page, 'Stay open');
  await cloud.click();
  await expect(view).toBeVisible();
  await expect(cloud).toHaveAttribute('aria-current', 'page');
  await expect(sidebar(page).locator('.row-open[aria-current="page"]')).toHaveCount(1);
});

test('a slow cloud chat keeps focus in the open phone drawer', async ({ page }) => {
  await startCloudChat(page, 'Slow cloud');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.reload();
  await page.route('**/api/cloud-chats/*', async (route) => {
    await gate;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 800 });
  const show = page.getByRole('button', { name: 'Show sidebar' });
  await show.click();
  await cloudRow(page, 'Slow cloud').click();
  await expect(page.getByRole('main', { name: 'Cloud chat', exact: true })).toBeVisible();
  await show.click();
  const close = sidebar(page).getByRole('button', { name: 'Close sidebar' });
  await close.focus();
  release();
  await expect(page.locator('.cloud-input')).toBeAttached();
  await expect(close).toBeFocused();
});
