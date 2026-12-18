import { expect, type Page } from '@playwright/test';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';
import { STUB_URL } from './ticket-seed.ts';

export const runsOn = (page: Page) => page.getByRole('button', { name: /^Runs on / });

export async function hostedSection(page: Page) {
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Hosted Spark' }).click();
  return page.getByRole('dialog', { name: 'Hosted Spark' });
}

export async function connect(page: Page) {
  const settings = await hostedSection(page);
  await settings.getByRole('textbox', { name: 'Hosted Spark address' }).fill(STUB_URL);
  const popup = page.waitForEvent('popup');
  await settings.getByRole('button', { name: 'Connect' }).click();
  await (await popup).close();
  const card = settings.getByRole('region', { name: 'Team Spark' });
  await expect(card.getByText('Connected', { exact: true })).toBeVisible();
  return { settings, card };
}

export async function chooseCloud(page: Page) {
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

export async function startCloudChat(page: Page, task: string) {
  await chooseCloud(page);
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(task);
  await input.press('Enter');
  const view = page.getByRole('main', { name: new RegExp(`^Cloud chat: ${task}`) });
  await expect(view).toBeVisible();
  return view;
}
