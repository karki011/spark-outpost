import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { capture, captureClip, seedNavigation } from './unified-navigation-seed.ts';

let base = '';
test.beforeEach(async ({ page }) => {
  base = await seedNavigation(page);
});
test.afterEach(() => {
  if (base) rmSync(base, { recursive: true, force: true });
});
test('the main rail returns to the focused chat from GitHub', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  const row = side.locator('li.row').filter({ hasText: 'Reconcile session counts' });
  await side
    .locator('li.row')
    .filter({ hasText: 'Scout voice controls' })
    .locator('.row-open')
    .click();
  await row.locator('.row-open').click();
  const face = row.locator('.chat-face');
  const color = await face.getAttribute('data-color');
  await side.getByRole('button', { name: /Search & commands/ }).click();
  await page
    .getByRole('dialog', { name: 'Search & commands' })
    .getByRole('button', { name: 'GitHub', exact: true })
    .last()
    .click();
  await expect(side).toBeHidden();
  await expect(page.locator('.rail .recent-chats button')).toHaveCount(5);
  await capture(page, 'github-rail');
  await expect(page.locator('.rail .side-toggle')).toHaveCount(0);
  await expect(page.locator('.workspace-tools')).toHaveCount(0);
  const back = page.getByRole('button', { name: 'Back to Reconcile session counts · Working' });
  await expect(back.locator('.chat-face')).toHaveAttribute('data-color', color!);
  await expect(back).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(back).toHaveCSS('box-shadow', 'none');
  expect((await back.locator('.chat-face').boundingBox())?.width).toBeGreaterThan(22);
  const shortcuts = page.getByRole('group', { name: 'Recent chats' }).getByRole('button');
  await expect(shortcuts).toHaveCount(5);
  await expect(shortcuts.first()).toHaveAccessibleName(/Reconcile session counts/);
  await expect(shortcuts.nth(1)).toHaveAccessibleName(/Scout voice controls/);
  await shortcuts.nth(1).hover();
  await back.hover();
  await expect(page.getByRole('tooltip')).toContainText('Reconcile session counts · Working');
  await expect(page.getByRole('tooltip')).toHaveAttribute('data-placed', 'right');
  await captureClip(page, 'return-chat', 520, 620);
  await page.setViewportSize({ width: 1100, height: 260 });
  await shortcuts.last().focus();
  await expect(shortcuts.last()).toBeInViewport();
  await back.click();
  await expect(side).toBeVisible();
  await expect(shortcuts).toHaveCount(5);
  await expect(shortcuts.first()).toHaveAttribute('aria-current', 'true');
  const bar = await shortcuts.first().evaluate((button) => {
    const style = getComputedStyle(button, '::after');
    const edge = button.getBoundingClientRect().left + parseFloat(style.left);
    return {
      width: style.width,
      edge,
      rail: button.closest('.rail')!.getBoundingClientRect().left,
    };
  });
  expect(bar.width).toBe('3px');
  expect(bar.edge).toBeCloseTo(bar.rail, 0);
  await expect(shortcuts.nth(1)).not.toHaveAttribute('aria-current');
  expect(
    await shortcuts.nth(1).evaluate((button) => getComputedStyle(button, '::after').content),
  ).toBe('none');
  await shortcuts.last().focus();
  await expect(shortcuts.last()).toBeInViewport();
  await shortcuts.first().focus();
  await expect(shortcuts.first()).toBeInViewport();
  await expect(page.locator('header.chat-head h1')).toHaveText('Reconcile session counts');
});

test('a recent chat opens directly from the main rail', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  await side.getByRole('button', { name: /Search & commands/ }).click();
  await page
    .getByRole('dialog', { name: 'Search & commands' })
    .getByRole('button', { name: 'Tickets', exact: true })
    .last()
    .click();
  await expect(page.locator('nav.side')).toBeHidden();
  const recent = page.locator('.rail .recent-chats button').nth(1);
  await expect(recent).toHaveAccessibleName(/^Open .+/);
  const title = (await recent.getAttribute('aria-label'))!.split(' · ')[0]!.replace(/^Open /, '');
  await recent.press('Enter');
  await expect(side).toBeVisible();
  await expect(page.locator('header.chat-head h1')).toHaveText(title);
  const blobs = page.locator('.rail .recent-chats button');
  await expect(blobs).toHaveCount(5);
  await expect(blobs.last()).toBeInViewport();
  await capture(page, 'camps-recent');
  await side.getByRole('button', { name: /^Lookout/ }).click();
  await expect(blobs).toHaveCount(5);
  await blobs.first().click();
  await expect(page.locator('header.chat-head h1')).toHaveText(title);
  await side.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(blobs).toHaveCount(5);
  await blobs.nth(1).click();
  await expect(side).toBeVisible();
  await expect(page.locator('header.chat-head h1')).not.toHaveText(title);
});

test('recent chats reveal the floating drawer and preserve the docked preference', async ({
  page,
}) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  await side.locator('.row-open').first().click();
  await side.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.setViewportSize({ width: 680, height: 800 });
  await expect(page.locator('.app')).toHaveClass(/side-float/);
  for (const label of [/^Back to /, /^Open /]) {
    await page.locator('.rail [data-view="sparks"]').click();
    const recent = page
      .getByRole('group', { name: 'Recent chats' })
      .getByRole('button', { name: label })
      .first();
    const title = (await recent.getAttribute('aria-label'))!.split(' · ')[0]!.replace(label, '');
    await recent.click();
    await expect(side).toBeInViewport();
    await expect(page.locator('header.chat-head h1')).toHaveText(title);
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.app')).toHaveClass(/collapsed/);
});

test('a recent chat opens the drawer on the first visit from Sparks', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem('spark-outpost.view', 'sparks');
    localStorage.setItem('spark-outpost.sidebar.collapsed', '1');
  });
  await page.goto('/');
  await page
    .getByRole('group', { name: 'Recent chats' })
    .getByRole('button', { name: /^Open / })
    .first()
    .click();
  await expect(page.locator('.app')).toHaveClass(/side-float/);
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeInViewport();
  expect(await page.evaluate(() => localStorage.getItem('spark-outpost.sidebar.collapsed'))).toBe(
    '1',
  );
});
