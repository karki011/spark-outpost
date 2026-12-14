import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { TeammateList, TeammateView } from '../../packages/contracts/src/index.ts';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

const main = (page: Page) => page.locator('main.sparks');
const card = (page: Page, name: string) =>
  main(page).getByRole('button', { name: new RegExp(`^Open ${name}\\.`) });
const more = (page: Page, name: string) => page.getByRole('button', { name: `More for ${name}` });
const menu = (page: Page, name: string) => page.getByRole('menu', { name: `More for ${name}` });
const who = (page: Page, name: string) => page.getByRole('complementary', { name });

async function show(page: Page, sparkId: string, live: Partial<TeammateView>) {
  await page.route('**/api/teammates', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as TeammateList;
    const teammates = list.teammates.map((spark) =>
      spark.id === sparkId ? { ...spark, ...live } : spark,
    );
    await route.fulfill({ response, json: { ...list, teammates } });
  });
}

async function passesAxe(page: Page) {
  await animationsSettled(page);
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('main.sparks')
    .analyze();
  expect(scan.violations).toEqual([]);
}

test('the ··· menu opens each editor by keyboard, names it, and gives focus back', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await addSpark(page, { name: 'Pip', role: 'Code reviewer', instructions: 'Read the diff.' });
  await openSparksPage(page);
  await card(page, 'Pip').focus();
  await page.keyboard.press('Enter');
  await expect(who(page, 'Pip')).toBeVisible();
  await expect(main(page).getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Setup', exact: true })).toHaveCount(0);

  await more(page, 'Pip').focus();
  await expect(more(page, 'Pip')).toHaveAttribute('aria-haspopup', 'menu');
  await page.keyboard.press('Enter');
  await expect(more(page, 'Pip')).toHaveAttribute('aria-expanded', 'true');
  await expect(menu(page, 'Pip').getByRole('menuitem')).toHaveText([
    'Setup',
    /^Instructions and skills/,
    /^Files/,
    /^Memory/,
    'Try it',
    'Ask an agent',
  ]);
  await expect(menu(page, 'Pip').getByRole('menuitem', { name: 'Setup' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page, 'Pip')).toHaveCount(0);
  await expect(more(page, 'Pip')).toBeFocused();

  const routes = [
    { label: 'Setup', downs: 0, holds: page.getByRole('textbox', { name: 'Name' }) },
    { label: 'Instructions and skills', downs: 1, holds: page.getByRole('tree') },
    { label: 'Files', downs: 2, holds: page.getByRole('tree') },
  ] as const;
  for (const route of routes) {
    await more(page, 'Pip').focus();
    await page.keyboard.press('Enter');
    for (let n = 0; n < route.downs; n += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const region = page.getByRole('region', { name: route.label, exact: true });
    await expect(region).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: route.label })).toBeFocused();
    await expect(route.holds).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Pip' })).toBeVisible();
    await passesAxe(page);

    await page.getByRole('button', { name: 'Back to Pip' }).focus();
    await page.keyboard.press('Enter');
    await expect(region).toHaveCount(0);
    await expect(more(page, 'Pip')).toBeFocused();
  }

  await more(page, 'Pip').click();
  await page.mouse.click(5, 5);
  await expect(menu(page, 'Pip')).toHaveCount(0);
});

test('a Spark left on an editor comes back on it, with what was typed', async ({ page }) => {
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await addSpark(page, { name: 'Wren', role: 'Docs writer' });
  await openSparksPage(page);
  await card(page, 'Pip').click();
  const setup = await openSparkEditor(page, 'Pip', 'Setup');
  await setup.getByRole('textbox', { name: 'Role' }).fill('Release reviewer');

  await page.getByRole('button', { name: 'Back to Pip' }).click();
  await page.getByRole('button', { name: 'All Sparks' }).click();
  await expect(card(page, 'Pip')).toBeFocused();
  await card(page, 'Wren').click();
  await expect(who(page, 'Wren')).toBeVisible();
  await page.getByRole('button', { name: 'All Sparks' }).click();

  await card(page, 'Pip').click();
  await expect(who(page, 'Pip')).toBeVisible();
  const again = await openSparkEditor(page, 'Pip', 'Setup');
  await expect(again.getByRole('textbox', { name: 'Role' })).toHaveValue('Release reviewer');
});

test('found something is a look and words on the face, the chip and the card, never a state', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const pip = await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await addSpark(page, { name: 'Wren', role: 'Docs writer' });
  const live: Partial<TeammateView> = { foundSomething: 2 };
  await show(page, pip, live);
  await openSparksPage(page);

  await expect(card(page, 'Pip')).toHaveAccessibleName(/Idle · found something\.$/);
  await expect(card(page, 'Pip').locator('.tm-face')).toHaveAttribute('data-look', 'found');
  await expect(card(page, 'Pip').locator('.tm-face-badge')).toHaveText('2');
  await expect(card(page, 'Wren').locator('.tm-face-badge')).toHaveCount(0);
  await passesAxe(page);

  await card(page, 'Pip').click();
  const pill = who(page, 'Pip').locator('.spk-state-pill');
  await expect(pill).toHaveText('Idle · found something');
  await expect(pill.locator('svg')).toHaveCount(1);
  await expect(who(page, 'Pip').locator('.spk-say')).toHaveText('2 of my checks found something.');
  await expect(who(page, 'Pip').locator('.tm-face')).toHaveAttribute('aria-hidden', 'true');
  await expect(who(page, 'Pip').locator('.tm-face-badge')).toHaveText('2');
  await passesAxe(page);

  Object.assign(live, { state: 'needs_you', needsYou: 1 });
  await page.request.patch(`/api/teammates/${pip}`, { data: { role: 'Reviewer' } });
  await expect(pill).toHaveText('Needs you');
  await expect(who(page, 'Pip').locator('.tm-face')).toHaveAttribute('data-look', 'needs_you');
  await expect(who(page, 'Pip').locator('.tm-face-badge')).toHaveText('?');
});

test('at phone width the page is one column with who the Spark is first', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'More' })
    .click();
  await page
    .getByRole('group', { name: 'More destinations' })
    .getByRole('button', { name: 'Sparks' })
    .click();
  await card(page, 'Pip').click();

  const identity = await who(page, 'Pip').boundingBox();
  const working = await page.getByRole('region', { name: 'Working in' }).boundingBox();
  expect(identity && working && identity.y + identity.height <= working.y).toBe(true);
  expect(Math.abs((identity?.x ?? 0) - (working?.x ?? 99))).toBeLessThan(2);
  for (const control of [
    who(page, 'Pip').getByRole('button', { name: 'Talk to Pip' }),
    more(page, 'Pip'),
    page.getByRole('button', { name: 'All Sparks' }),
  ]) {
    expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(28);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await passesAxe(page);
});

test('a Spark’s face in its chat listens while the user types to it', async ({ page }) => {
  await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await openSparksPage(page);
  await card(page, 'Pip').click();
  await who(page, 'Pip').getByRole('button', { name: 'Talk to Pip' }).click();

  const input = page.getByRole('textbox', { name: 'Message' });
  await expect(input).toBeVisible();
  const face = page.locator('.tm-head .tm-face');
  await expect(face).toHaveAttribute('data-look', 'idle');
  await expect(face).toHaveAttribute('aria-hidden', 'true');

  await input.fill('Can you look at the release branch?');
  await expect(face).toHaveAttribute('data-look', 'listening');
  await input.fill('');
  await expect(face).toHaveAttribute('data-look', 'idle');
  await input.fill('Again');
  await expect(face).toHaveAttribute('data-look', 'listening');
  await input.blur();
  await expect(face).toHaveAttribute('data-look', 'idle');
});
