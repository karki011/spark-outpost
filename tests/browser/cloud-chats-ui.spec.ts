import { expect, test, type Page } from '@playwright/test';
import { startCloudChat } from './cloud-chats-support.ts';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { STUB_URL } from './ticket-seed.ts';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async () => {
  await fetch(`${STUB_URL}/hosted-test/reset`);
  await resetTestDatabase({ onboarded: true });
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Chats' });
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
    .getByRole('tab', { name: /History/ })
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
