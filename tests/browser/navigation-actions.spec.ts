import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats, openFromMore } from './navigation.ts';
import { openCommands, openDestination } from './command-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('commands keep destinations and actions on one line and wrap keyboard selection', async ({
  page,
}) => {
  await openChats(page);
  const menu = await openCommands(page);
  for (const name of [
    'Sparks',
    'Map',
    'Analytics',
    'Docs',
    'Remote control',
    'Settings',
    'Pause Spark',
    'What’s new',
    'Send feedback',
  ]) {
    const label = menu.getByRole('button', { name, exact: true }).locator('span').last();
    await expect(label).toBeVisible();
    expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  const input = menu.getByRole('combobox');
  await expect(input).toBeFocused();
  await expect(menu.getByRole('columnheader', { name: 'Navigate' })).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('row', { selected: true })).toHaveAccessibleName(
    /^Actions, Send feedback/,
  );
  await expect(menu.locator('.chosen .destination')).toHaveAccessibleName('Send feedback');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(
    page
      .getByRole('navigation', { name: 'Camps' })
      .getByRole('button', { name: /^Search & commands/ }),
  ).toBeFocused();
});

test('Docs can be pinned, survives reload and unpins from the rail', async ({ page }) => {
  await openChats(page);
  const sidebar = page.getByRole('navigation', { name: 'Workspace' });
  const docs = sidebar.getByRole('button', { name: 'Docs', exact: true });
  await expect(docs).toHaveCount(0);
  const menu = await openCommands(page);
  await menu.getByRole('button', { name: 'Pin Docs', exact: true }).click();
  await menu.getByRole('button', { name: 'Docs', exact: true }).click();
  await expect(page.getByRole('main', { name: 'Docs' })).toBeVisible();
  await expect(docs).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(docs).toHaveAttribute('aria-current', 'page');
  await docs.click({ button: 'right' });
  const editor = page.getByRole('dialog', { name: 'Customize navigation' });
  await editor.getByRole('button', { name: 'Remove Docs' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(docs).toHaveCount(0);
  await openDestination(page, 'Settings');
  await expect(page.getByRole('dialog', { name: 'General' })).toBeVisible();
});

test('Sparks and Map open using search and shortcut hints', async ({ page }) => {
  await openChats(page);
  await openFromMore(page, 'Sparks');
  await expect(page.getByRole('heading', { level: 1, name: 'Sparks' })).toBeVisible();
  const menu = await openCommands(page);
  await menu.getByRole('combobox').fill('Map');
  const keys = await menu
    .getByRole('button', { name: 'Map', exact: true })
    .locator('small')
    .innerText();
  const digit = /(\d)$/.exec(keys)![1];
  await page.keyboard.press('Escape');
  await page.keyboard.press(`ControlOrMeta+Alt+Digit${digit}`);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('spark-outpost.view')))
    .toBe('map');
});

test('pausing from commands offers Resume until Spark resumes', async ({ page }) => {
  await openChats(page);
  await openDestination(page, 'Pause Spark');
  const resume = (await openCommands(page)).getByRole('button', {
    name: 'Resume Spark',
    exact: true,
  });
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(
    (await openCommands(page)).getByRole('button', { name: 'Pause Spark' }),
  ).toBeEnabled();
});
