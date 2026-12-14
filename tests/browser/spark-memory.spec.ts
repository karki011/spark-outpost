import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addSpark, openSparkEditor } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { openChats, openFromMore } from './navigation.ts';
import { asPairedPhone } from './paired-phone.ts';

const COMMANDS = '/api/memory/commands';
let juniper: string;

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, catalog: true });
  juniper = await addSpark(page, { name: 'Juniper', role: 'Code reviewer' });
  await addSpark(page, { name: 'Atlas', role: 'Release notes' });
});

const sparks = (page: Page) => page.locator('main.sparks');
const memory = (page: Page) => page.getByRole('region', { name: 'What Juniper remembers' });
const input = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const lines = async (page: Page) =>
  (
    (await (await page.request.get(`/api/teammates/${juniper}/memory`)).json()) as {
      lines: { text: string }[];
    }
  ).lines.map((line) => line.text);
const runsOf = async (page: Page, chatId: string) =>
  ((await (await page.request.get(`/api/conversations/${chatId}`)).json()) as { runs: unknown[] })
    .runs.length;

function memoryPosts(page: Page): string[] {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === COMMANDS) {
      posts.push(request.postData() ?? '');
    }
  });
  return posts;
}

async function openJuniper(page: Page) {
  await page.goto('/');
  await openFromMore(page, 'Sparks');
  await sparks(page)
    .getByRole('button', { name: /^Open Juniper\./ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Juniper' })).toBeVisible();
}

async function newChat(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  await expect(input(page)).toBeFocused();
}

async function chatWithOneTurn(page: Page): Promise<string> {
  await newChat(page);
  await input(page).fill('Say hello');
  await input(page).press('Enter');
  await expect(page.locator('.md', { hasText: 'You wrote: "Say hello"' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible();
  const chats = (await (await page.request.get('/api/conversations')).json()) as { id: string }[];
  return chats[0]!.id;
}

async function sharedSizes(page: Page) {
  const heights = await memory(page).evaluate((region) =>
    Array.from(region.querySelectorAll<HTMLElement>('.btn, input.inp')).map((control) => ({
      name: control.getAttribute('aria-label') ?? control.textContent ?? '',
      wanted: control.classList.contains('xs') ? 28 : 32,
      height: Math.round(control.getBoundingClientRect().height),
    })),
  );
  expect(heights.length).toBeGreaterThan(0);
  expect(heights.filter((control) => control.height !== control.wanted)).toEqual([]);
  const small = await memory(page).evaluate((region) =>
    Array.from(region.querySelectorAll<HTMLElement>('*'))
      .filter((node) => node.childElementCount === 0 && (node.textContent ?? '').trim() !== '')
      .map((node) => parseFloat(getComputedStyle(node).fontSize))
      .filter((size) => size < 12),
  );
  expect(small).toEqual([]);
}

test('a Spark’s Memory adds, edits and removes lines from the keyboard', async ({ page }) => {
  await openJuniper(page);
  await openSparkEditor(page, 'Juniper', 'Memory');
  await expect(memory(page)).toContainText(
    'Nothing yet. Type “Juniper, remember …” in any chat, or add a line here.',
  );
  await expect(memory(page)).toContainText('0 of 20 lines · 0 of 1,500 characters');

  const add = memory(page).getByRole('textbox', { name: 'Add a line for Juniper' });
  await add.fill('We ship on Thursdays');
  await add.press('Enter');
  const row = memory(page).getByRole('listitem');
  await expect(row).toContainText('We ship on Thursdays');
  await expect(row).toContainText('You added this');
  await expect(add).toHaveValue('');
  await expect(add).toBeFocused();
  await expect(memory(page)).toContainText('1 of 20 lines · 20 of 1,500 characters');

  await add.fill('we ship on thursdays.');
  await add.press('Enter');
  await expect(memory(page).getByRole('alert')).toHaveText('Juniper already remembers this.');
  await add.fill('');

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(
    memory(page).getByRole('button', { name: 'Edit: We ship on Thursdays' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  const field = memory(page).getByRole('textbox', { name: 'Edit line' });
  await expect(field).toBeFocused();
  await sharedSizes(page);
  await field.fill('We ship on Fridays');
  await expect(memory(page)).toContainText('18 of 200');
  await field.press('Enter');
  const edit = memory(page).getByRole('button', { name: 'Edit: We ship on Fridays' });
  await expect(edit).toBeFocused();
  expect(await lines(page)).toEqual(['We ship on Fridays']);

  await sharedSizes(page);
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('main.sparks')
    .analyze();
  expect(scan.violations).toEqual([]);

  await page.keyboard.press('Tab');
  await expect(
    memory(page).getByRole('button', { name: 'Remove: We ship on Fridays' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(await lines(page)).toEqual([]);

  await page.reload();
  await openFromMore(page, 'Sparks');
  await sparks(page)
    .getByRole('button', { name: /^Open Juniper\./ })
    .click();
  await page.getByRole('button', { name: 'More for Juniper' }).click();
  await expect(page.getByRole('menuitem', { name: /^Memory/ })).toContainText('0 lines');
});

test('a typed “Juniper, remember …” saves a line, starts no turn, and Undo removes it', async ({
  page,
}) => {
  const chatId = await chatWithOneTurn(page);
  await input(page).fill('Juniper, remember we ship on Thursdays');
  await expect(page.locator('.composer .hint')).toHaveText(
    'Saves to Juniper’s memory · all camps · no message is sent',
  );
  await input(page).press('Enter');

  const note = page.locator('.thread .memory-note');
  await expect(note).toContainText('Remembered for Juniper');
  await expect(note).toHaveCount(1);
  await expect(input(page)).toHaveValue('');
  await expect(input(page)).toBeFocused();
  await expect(page.locator('.composer .memory-note')).toHaveCount(0);
  expect(await lines(page)).toEqual(['we ship on Thursdays']);
  expect(await runsOf(page, chatId)).toBe(1);
  await expect(page.locator('.thread')).not.toContainText('we ship on Thursdays');

  await page.reload();
  await expect(note).toContainText('Remembered for Juniper');
  expect(await runsOf(page, chatId)).toBe(1);

  await note.getByRole('button', { name: 'Undo remembering for Juniper' }).click();
  await expect(note).toHaveText('Not remembered');
  await expect(note.getByRole('button')).toHaveCount(0);
  expect(await lines(page)).toEqual([]);
  await page.reload();
  await expect(note).toHaveText('Not remembered');
});

test('View on the chat line opens the Spark’s Memory, where the line names its chat', async ({
  page,
}) => {
  await chatWithOneTurn(page);
  await input(page).fill('@Juniper remember reviews lead with severity');
  await input(page).press('Enter');
  const note = page.locator('.thread .memory-note');
  await note.getByRole('button', { name: 'View Juniper’s memory' }).click();
  await expect(page.getByRole('region', { name: 'Memory', exact: true })).toBeVisible();
  const row = memory(page).getByRole('listitem');
  await expect(row).toContainText('reviews lead with severity');
  await row.getByRole('button', { name: /^Open the chat ‘Say hello’/ }).click();
  await expect(page.locator('.thread .memory-note')).toContainText('Remembered for Juniper');
});

test('a command in a chat with no message yet saves without creating a chat', async ({ page }) => {
  await newChat(page);
  const before = await (await page.request.get('/api/conversations')).json();
  await input(page).fill('Juniper, remember we ship on Thursdays');
  await input(page).press('Enter');
  const note = page.locator('.composer .memory-note');
  await expect(note).toContainText('Remembered for Juniper');
  await expect(input(page)).toHaveValue('');
  expect(await lines(page)).toEqual(['we ship on Thursdays']);
  expect(await (await page.request.get('/api/conversations')).json()).toEqual(before);
  await expect(page.locator('.thread .user')).toHaveCount(0);

  await note.getByRole('button', { name: 'Undo remembering for Juniper' }).click();
  await expect(note).toHaveText('Not remembered');
  expect(await lines(page)).toEqual([]);
});

test('an unknown name keeps the draft and saves nothing until a Spark is picked', async ({
  page,
}) => {
  const chatId = await chatWithOneTurn(page);
  const posts = memoryPosts(page);
  await input(page).fill('Junipr, remember we ship on Thursdays');
  await input(page).press('Enter');
  const note = page.locator('.composer .memory-note');
  await expect(note).toContainText('No Spark has that name, so nothing was saved.');
  await expect(input(page)).toHaveValue('Junipr, remember we ship on Thursdays');
  expect(posts).toEqual([]);
  expect(await lines(page)).toEqual([]);
  expect(await runsOf(page, chatId)).toBe(1);
  expect((await (await page.request.get('/api/about-me')).json()).lines).toEqual([]);

  await note.getByRole('button', { name: 'Save to' }).click();
  await page
    .getByRole('menu', { name: 'Save to' })
    .getByRole('menuitemradio', { name: 'Juniper' })
    .click();
  await expect(page.locator('.thread .memory-note')).toContainText('Remembered for Juniper');
  await expect(input(page)).toHaveValue('');
  expect(await lines(page)).toEqual(['we ship on Thursdays']);
  expect(await runsOf(page, chatId)).toBe(1);
});

test('the assistant’s name saves to About me', async ({ page }) => {
  expect(
    (await page.request.put('/api/spark-assistant/identity', { data: { name: 'Nova' } })).ok(),
  ).toBe(true);
  const chatId = await chatWithOneTurn(page);
  await input(page).fill('Nova, remember I prefer short answers');
  await expect(page.locator('.composer .hint')).toHaveText(
    'Saves to About me · no message is sent',
  );
  await input(page).press('Enter');
  const note = page.locator('.thread .memory-note');
  await expect(note).toContainText('Remembered about you');
  const about = (await (await page.request.get('/api/about-me')).json()) as {
    lines: { text: string }[];
  };
  expect(about.lines.map((line) => line.text)).toEqual(['I prefer short answers']);
  expect(await lines(page)).toEqual([]);
  expect(await runsOf(page, chatId)).toBe(1);

  await note.getByRole('button', { name: 'View About me' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Memory' }).getByRole('textbox', { name: 'About me' }),
  ).toHaveValue('I prefer short answers');
});

test('Home’s assistant box saves a command without asking the assistant', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: /^Home/ })
    .click();
  const box = page.getByRole('textbox', { name: 'Ask Spark' });
  await box.fill('Juniper, remember we ship on Thursdays');
  await expect(page.locator('.hbox-note')).toHaveText(
    'Saves to Juniper’s memory · all camps · no message is sent',
  );
  await box.press('Enter');
  await expect(page.locator('.hbox .memory-note')).toContainText('Remembered for Juniper');
  await expect(box).toHaveValue('');
  expect(await lines(page)).toEqual(['we ship on Thursdays']);
  await expect(page.locator('.htalk')).toHaveCount(0);
});

test('a paired device sees no Memory and its typed command goes as an ordinary message', async ({
  page,
}) => {
  await asPairedPhone(page);
  const posts = memoryPosts(page);
  await openJuniper(page);
  await page.getByRole('button', { name: 'More for Juniper' }).click();
  await expect(page.getByRole('menuitem', { name: /^Files/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Memory/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await newChat(page);
  await input(page).fill('Junipr, remember we ship on Thursdays');
  await expect(page.locator('.composer .hint')).not.toContainText('Saves to');
  await input(page).press('Enter');
  await expect(
    page.locator('.md', { hasText: 'You wrote: "Junipr, remember we ship on Thursdays"' }),
  ).toBeVisible({ timeout: 15_000 });
  expect(posts).toEqual([]);
  await expect(page.locator('.memory-note')).toHaveCount(0);
});
