import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { calls, withDesktopBrowser } from './desktop-browser.ts';
import { toggleHeaderPane } from './header-menu.ts';
import { openChats } from './navigation.ts';
import { clickSettings, openIntegration } from './command-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
});

async function openPane(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await toggleHeaderPane(page, 'Browser');
  const pane = page.getByRole('region', { name: 'Browser' });
  await expect(pane).toBeVisible();
  const started = (await calls(page, 'start')) as { chatId: string }[];
  return { pane, chatId: started[0]!.chatId };
}

async function push(page: Page, chatId: string, tab: Record<string, unknown>) {
  await page.evaluate(
    ([chat, item]) => {
      (window as unknown as { browserPush: (id: string, tabs: unknown[]) => void }).browserPush(
        chat as string,
        [item],
      );
    },
    [chatId, tab] as const,
  );
}

const agentTab = { title: 'Docs', url: 'http://localhost:5173/docs', owner: 'agent', active: true };

test('an agent tab stays open after its turn, pinning stops reuse and × closes it', async ({
  page,
}) => {
  await withDesktopBrowser(page);
  const { pane, chatId } = await openPane(page);
  await push(page, chatId, { ...agentTab, driving: true });
  const pin = pane.getByRole('button', { name: 'Keep Docs open' });
  await expect(pin).toHaveAttribute(
    'title',
    'Stays open until you close it. Pin so the agent doesn’t reuse it',
  );
  await expect(pane.getByText('Stays open until you close it')).toHaveCount(0);

  await push(page, chatId, agentTab);
  await expect(pane.getByRole('tab', { name: /Docs/ })).toBeVisible();

  await pin.click();
  expect((await calls(page, 'command')).at(-1)).toEqual({
    chatId,
    command: { command: 'pin', tabId: 't1', pinned: true },
  });

  await push(page, chatId, { ...agentTab, kept: true });
  await expect(pin).toHaveAttribute('title', 'Kept open until you close it');
  await expect(pane.getByText('Kept open until you close it')).toHaveCount(0);

  await push(page, chatId, { ...agentTab, pinned: true });
  await expect(pane.getByRole('button', { name: 'Unpin Docs' })).toHaveAttribute(
    'title',
    'Pinned: the agent won’t reuse it',
  );

  await push(page, chatId, { ...agentTab, owner: 'user' });
  await expect(pin).toHaveCount(0);

  await push(page, chatId, agentTab);
  await pane.getByRole('button', { name: 'Close Docs' }).click();
  expect((await calls(page, 'command')).at(-1)).toEqual({
    chatId,
    command: { command: 'close', tabId: 't1' },
  });
});

test('Reload works on a page that did not load', async ({ page }) => {
  await withDesktopBrowser(page);
  const { pane, chatId } = await openPane(page);
  await push(page, chatId, { ...agentTab, owner: 'user', error: 'ERR_CONNECTION_REFUSED' });
  await expect(pane.getByText('This page didn’t load')).toBeVisible();
  await expect(pane.getByText('Nothing is answering at this address.')).toBeVisible();
  await expect(pane.getByText('ERR_CONNECTION_REFUSED')).toBeVisible();
  const before = (await calls(page, 'command')).length;
  const reload = { chatId, command: { command: 'reload', tabId: 't1' } };
  await pane.getByRole('button', { name: 'Reload' }).click();
  await pane.getByRole('button', { name: 'Try again' }).click();
  expect((await calls(page, 'command')).slice(before)).toEqual([reload, reload]);
});

test('the address bar shows a line while the page loads', async ({ page }) => {
  await withDesktopBrowser(page);
  const { pane, chatId } = await openPane(page);
  const loading = pane.getByRole('progressbar', { name: 'Loading page' });
  await push(page, chatId, { ...agentTab, owner: 'user', loading: true });
  await expect(loading).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Stop loading' })).toBeVisible();
  await push(page, chatId, { ...agentTab, owner: 'user' });
  await expect(loading).toHaveCount(0);
});

test('the toolbar and Alt+Cmd+I open developer tools for the shown tab', async ({ page }) => {
  await withDesktopBrowser(page);
  const { pane, chatId } = await openPane(page);
  await push(page, chatId, { ...agentTab, owner: 'user' });
  const open = pane.getByRole('button', { name: /^Open developer tools \((⌥⌘I|Ctrl\+Alt\+I)\)$/ });
  await open.click();
  expect((await calls(page, 'command')).at(-1)).toEqual({
    chatId,
    command: { command: 'devtools', tabId: 't1' },
  });

  const before = (await calls(page, 'command')).length;
  await open.focus();
  await page.keyboard.press('Alt+Meta+KeyI');
  const sent = await calls(page, 'command');
  expect(sent).toHaveLength(before + 1);
  expect(sent.at(-1)).toEqual({ chatId, command: { command: 'devtools', tabId: 't1' } });
});

test('Settings signs out of one site or of everything in the one Browser pane profile', async ({
  page,
}) => {
  await withDesktopBrowser(page);
  await page.goto('/');
  await openIntegration(page, 'Browser pane');
  const settings = page.getByRole('dialog', { name: 'Integrations' });
  const sites = settings.getByRole('group', { name: 'Signed-in sites' });
  await expect(sites.getByText('http://localhost')).toBeVisible();
  await sites.getByRole('button', { name: 'Sign out of http://localhost' }).click();
  await expect(sites.getByText('http://localhost')).toHaveCount(0);
  await expect(sites.getByText('https://docs.example.com')).toBeVisible();
  await sites.getByRole('button', { name: 'Sign out of everything' }).click();
  await expect(settings.getByText('No signed-in sites.')).toBeVisible();
  expect(await calls(page, 'signOut')).toEqual([{ origin: 'http://localhost' }, { origin: null }]);
  await expect(settings.getByRole('switch', { name: /Keep sign-ins/ })).toHaveCount(0);
});

test('Settings has no Browser pane section without the Mac app', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  await expect(page.getByRole('dialog', { name: 'General' })).toBeVisible();
  await page.getByRole('tab', { name: 'Integrations' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Integrations' }).getByText('Browser pane', { exact: true }),
  ).toHaveCount(0);
});
