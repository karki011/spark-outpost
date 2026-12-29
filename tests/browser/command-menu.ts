import type { Page } from '@playwright/test';

export async function seedPins(page: Page, ...views: string[]) {
  await page.addInitScript(
    (ids) => localStorage.setItem('spark-outpost.navigation.pins', JSON.stringify(ids)),
    views,
  );
}

export async function openSidebar(page: Page) {
  const sidebar = page.locator('nav.side:not([inert])');
  const reveal = page.getByRole('button', { name: /^(Show|Open) sidebar/ });
  await sidebar.or(reveal).first().waitFor();
  if (!(await sidebar.isVisible())) await reveal.first().click();
  return sidebar;
}
export async function openCommands(page: Page) {
  await page.locator('.rail').waitFor();
  if (await page.locator('nav.side[hidden]').count()) {
    await page.locator('.rail').getByRole('button', { name: 'More', exact: true }).click();
    await page.locator('.rail-sheet').getByRole('button', { name: 'Search & commands' }).click();
  } else {
    const sidebar = await openSidebar(page);
    await sidebar.getByRole('button', { name: /^Search & commands/ }).click();
  }
  const dialog = page.getByRole('dialog', { name: 'Search & commands' });
  await dialog.waitFor();
  return dialog;
}

export async function openDestination(page: Page, item: string | RegExp): Promise<void> {
  const dialog = await openCommands(page);
  await dialog.getByRole('button', { name: item, exact: true }).last().click();
}

export async function clickSettings(page: Page) {
  const rail = page.locator('.rail');
  await rail.waitFor();
  if ((await rail.getAttribute('inert')) !== null) await page.locator('.side-collapse').click();
  const gear = rail.getByRole('button', { name: 'Settings', exact: true });
  if (await gear.isVisible()) return gear.click();
  await rail.getByRole('button', { name: 'More' }).click();
  await page.locator('.rail-sheet').getByRole('button', { name: 'Settings', exact: true }).click();
}

export async function openSettingsTab(page: Page, tab: string): Promise<void> {
  await clickSettings(page);
  await page.getByRole('tab', { name: tab }).click();
}

export async function openIntegration(
  page: Page,
  section: 'Connectors' | 'Hosted Spark' | 'Browser pane',
) {
  await openSettingsTab(page, 'Integrations');
  await page.locator('.set-body summary').filter({ hasText: section }).click();
}

export async function openPullRequestSettings(page: Page) {
  await openDestination(page, 'GitHub');
  const main = page.getByRole('main', { name: 'GitHub' });
  await main.getByRole('button', { name: 'GitHub settings' }).click();
  const panel = main.getByRole('complementary', { name: 'GitHub settings' });
  await panel.getByRole('tab', { name: 'Your pull requests' }).click();
  return panel;
}
