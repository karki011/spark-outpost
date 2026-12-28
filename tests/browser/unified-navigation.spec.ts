import { test, expect, type Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';

let base = '';
const shots = process.env.SPARK_NAV_SHOTS;
async function capture(page: Page, name: string) {
  if (shots) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' });
  }
}
test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await page.emulateMedia({ colorScheme: 'dark' });
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-nav-')));
  const ids: string[] = [];
  for (const name of [
    'feature-web-apps',
    'telemetry-pipeline',
    'spark-outpost',
    'data-access-controls',
  ]) {
    const rootPath = path.join(base, name);
    mkdirSync(rootPath);
    const response = await page.request.post('/api/projects', { data: { rootPath } });
    expect(response.ok()).toBe(true);
    ids.push((await response.json()).id);
  }
  await seedChats(
    [
      'AI Signals reports',
      'Reconcile session counts',
      'Polish the My Work table',
      'Scout voice controls',
      'Backfill missing events',
      'Camp World lighting',
      'Review permissions drawer',
      'Update role scopes',
    ].map((title, i) => ({
      title,
      projectIds: [ids[[0, 1, 0, 2, 1, 2, 0, 3][i]!]!],
      minutesAgo: i + 1,
      run: { status: i === 1 || i === 5 ? 'running' : 'succeeded' },
    })),
  );
});
test.afterEach(() => {
  if (base) rmSync(base, { recursive: true, force: true });
});
for (const width of [1440, 390, 320]) {
  test('unified camp navigation at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 640 ? 844 : 930 });
    await page.goto('/');
    const side = page.getByRole('navigation', { name: 'Camps' });
    async function drawer() {
      if (width < 640) await page.locator('.side-toggle').first().click();
    }
    await expect(page.getByRole('main', { name: 'Lookout' })).toBeVisible();
    await expect(page.locator('.at-open').first()).toBeVisible();
    await capture(page, 'lookout-' + width);
    await drawer();
    const newChat = side.getByRole('button', { name: 'Start chat in…', exact: true });
    const commands = side.getByRole('button', { name: /^Search & commands/ });
    await expect(commands).toBeVisible();
    const start = (await newChat.boundingBox())!;
    const search = (await commands.boundingBox())!;
    expect(search.x).toBeGreaterThanOrEqual(start.x + start.width);
    expect(Math.abs(search.y + search.height / 2 - start.y - start.height / 2)).toBeLessThan(4);
    await capture(page, 'drawer-' + width);
    if (shots && width === 1440) {
      await commands.hover();
      await expect(page.getByRole('tooltip')).toContainText('Search & commands');
      await page.screenshot({
        path: path.join(shots, 'new-chat-search.png'),
        clip: { x: 0, y: 0, width: 460, height: 400 },
        animations: 'disabled',
      });
      await page.mouse.move(0, 0);
    }
    const selector = side.getByRole('button', { name: 'Group sessions' });
    expect((await selector.boundingBox())!.width).toBeGreaterThan(
      (await side.boundingBox())!.width * 0.7,
    );
    if (shots && width === 1440) {
      await selector.click();
      await expect(page.getByRole('menuitemradio', { name: 'Providers' })).toBeVisible();
      await side.screenshot({
        path: path.join(shots, 'wide-selector.png'),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
    }
    await newChat.click();
    await expect(page.getByText('Without a camp', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('What would you like to work on?')).toBeVisible();
    const choose = page.getByRole('button', { name: 'Choose camp' });
    await expect(choose).toBeVisible();
    const send = page.locator('.main[data-welcome] .send').first();
    await expect(send).toBeVisible();
    const row = await choose.boundingBox();
    const arrow = await send.boundingBox();
    expect(Math.abs(row!.y + row!.height / 2 - arrow!.y - arrow!.height / 2)).toBeLessThan(5);
    await capture(page, 'chat-' + width);
    await choose.click();
    await expect(page.getByText('Without a camp', { exact: true })).toBeVisible();
    if (width < 640) {
      const panel = page.getByRole('dialog', { name: 'Camp folders' });
      await expect.poll(async () => (await panel.boundingBox())?.width).toBe(width);
      const bounds = await panel.boundingBox();
      expect(bounds?.x).toBe(0);
      expect(bounds!.y + bounds!.height).toBeCloseTo(844, 0);
    }
    await capture(page, 'picker-' + width);
    await page.getByText('Without a camp', { exact: true }).click();
    await drawer();
    await commands.click();
    const palette = page.getByRole('dialog', { name: 'Search & commands' });
    await expect(palette).toBeVisible();
    await capture(page, 'search-' + width);
    if (width < 640) await palette.getByTitle('Unpin Sparks', { exact: true }).click();
    await palette.getByTitle('Pin Tickets', { exact: true }).click();
    await palette.getByRole('button', { name: 'Close' }).click();
    await page.locator('.rail').getByRole('button', { name: 'Tickets', exact: true }).click();
    await expect(page.locator('.chat-surface')).toBeHidden();
    if (width < 640) await expect(page.locator('.recent-chats button')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+k');
    await palette.getByTitle('Unpin Tickets', { exact: true }).click();
    await page.keyboard.press('Escape');
    await page.locator('.rail [data-view="chats"]').click();
    await newChat.click();
    await expect(page.getByText('Without a camp', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(choose).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+n');
    await expect(page.getByText('Without a camp', { exact: true })).toBeVisible();
  });
}

test('keyboard commands search, pin and open a session, then create a chat', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.at-open').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Search & commands' });
  const input = palette.getByRole('combobox');
  await input.fill('AI Signals');
  await palette.getByTitle('Pin AI Signals reports', { exact: true }).click();
  await expect(palette.getByTitle('Unpin AI Signals reports', { exact: true })).toBeVisible();
  await input.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'AI Signals reports' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+n');
  await expect(page.getByText('What would you like to work on?')).toBeVisible();
});

for (const width of [1440, 390]) {
  test('slow workspace keeps controls ready at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/(threads|conversations)$/, async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.lookout-preview')).toBeVisible();
      if (width === 1440) await expect(page.locator('#chat-list-panel .skel')).toBeVisible();
      await capture(page, 'loading-' + width);
      await page.keyboard.press('ControlOrMeta+n');
      await expect(page.getByText('Loading recent chats')).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Message' })).toBeEditable();
    } finally {
      release();
    }
    await expect(
      page.getByRole('region', { name: 'Recent chats' }).getByRole('button'),
    ).toHaveCount(3);
    await expect(page.getByText('Loading recent chats')).toHaveCount(0);
  });
}

test.describe('touch sidebar', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('touch sidebar reveals row controls only while editing', async ({ page }) => {
    await page.goto('/');
    await page.locator('.side-toggle').first().tap();
    const side = page.getByRole('navigation', { name: 'Camps' });
    await expect(side.getByText('AI Signals reports', { exact: true }).first()).toBeVisible();
    await expect(side.locator('.rgrip:visible,.rmenu:visible,.pgrip:visible')).toHaveCount(0);
    await side.getByRole('button', { name: 'Edit sidebar' }).tap();
    await expect(side.locator('.rgrip:visible').first()).toBeVisible();
    await capture(page, 'edit-390');
    await side.getByRole('button', { name: 'Options for AI Signals reports', exact: true }).tap();
    await expect(page.getByRole('menu', { name: 'Options for AI Signals reports' })).toBeVisible();
    await page.keyboard.press('Escape');
    await side.getByRole('button', { name: 'Finish editing sidebar' }).tap();
    await expect(side.locator('.rmenu:visible')).toHaveCount(0);
  });
});

for (const action of ['Archive', 'Delete']) {
  test(action + ' from Lookout keeps Lookout open', async ({ page }) => {
    await page.goto('/');
    const side = page.getByRole('navigation', { name: 'Camps' });
    const row = side.locator('li.row').filter({ hasText: 'Update role scopes' });
    await row.locator('.row-open').click();
    await expect(row).toHaveClass(/active/);
    await side.locator('.lookout-row').click();
    await expect(row).not.toHaveClass(/active/);
    await row.hover();
    await row.locator('.rmenu').click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    if (action === 'Delete') await page.getByRole('menuitem', { name: 'Confirm delete' }).click();
    await expect(row).toHaveCount(0);
    if (action === 'Archive')
      await expect(page.getByText('Archived Update role scopes', { exact: true })).toBeVisible();
    await expect(page.getByRole('main', { name: 'Lookout' })).toBeVisible();
    await side
      .locator('.row-open')
      .filter({ hasText: 'AI Signals reports' })
      .click({ modifiers: ['Alt'] });
    await expect(page.locator('.cpane[data-side="secondary"]')).toBeVisible();
    await expect(page.locator('.cpane[data-side="primary"]')).not.toContainText(
      'Update role scopes',
    );
  });
}

test('done state survives grouping and keyboard pinning without losing focus', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  const row = side.locator('li.row').filter({ hasText: 'Update role scopes' });
  const face = row.locator('.chat-face');
  await expect(face).toHaveCSS('filter', 'grayscale(1)');
  await side.getByRole('button', { name: 'Group sessions' }).click();
  await page.getByRole('menuitemradio', { name: 'Recent' }).click();
  await expect(face).toHaveCSS('filter', 'grayscale(1)');
  for (const pinned of [true, false]) {
    const options = row.locator('.rmenu');
    await options.focus();
    await page.keyboard.press('Space');
    await page
      .getByRole('menuitem', { name: pinned ? 'Pin' : 'Unpin', exact: true })
      .press('Enter');
    await expect(side.locator('.pinned-chats')).toHaveCount(pinned ? 1 : 0);
    await expect(options).toBeFocused();
    await expect(face).toHaveCSS('filter', 'grayscale(1)');
  }
});

test('filtering reveals a matching chat inside a collapsed provider', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  const group = side.getByRole('button', { name: 'Group sessions' });
  await group.click();
  await page.getByRole('menuitemradio', { name: 'Providers' }).click();
  const fold = side.locator('.fold').filter({ hasText: 'AI Signals reports' }).locator('.sec-head');
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await group.click();
  await page.getByRole('menuitem', { name: 'Filter chats' }).click();
  await side.getByRole('searchbox').fill('AI Signals reports');
  await expect(side.getByRole('button', { name: /^AI Signals reports/ })).toBeVisible();
  await side.getByRole('searchbox').clear();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
});

test('a delayed archive never takes the user back from Lookout', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  const row = side.locator('li.row').filter({ hasText: 'Update role scopes' });
  await row.locator('.row-open').click();
  await expect(row).toHaveClass(/active/);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/conversations/*', async (route) => {
    if (route.request().method() === 'PATCH') await wait;
    await route.continue();
  });
  try {
    await row.hover();
    await row.locator('.rmenu').click();
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
    await expect(row).toHaveCount(0);
    await side.locator('.lookout-row').click();
    await expect(page.getByRole('main', { name: 'Lookout' })).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText('Archived Update role scopes', { exact: true })).toBeVisible();
  await expect(page.getByRole('main', { name: 'Lookout' })).toBeVisible();
});

test('unpinning to a folded provider returns focus to its toggle', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  await side.getByRole('button', { name: 'Group sessions' }).click();
  await page.getByRole('menuitemradio', { name: 'Providers' }).click();
  const fold = side
    .locator('.fold')
    .filter({ hasText: 'Reconcile session counts' })
    .locator('.sec-head');
  const row = side.locator('li.row').filter({ hasText: 'AI Signals reports' });
  await row.hover();
  await expect(row.locator('.quick-pin')).toHaveCount(0);
  await row.locator('.row-open').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(side.locator('.pinned-chats')).toHaveCount(1);
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await row.locator('.rmenu').click();
  await page.getByRole('menuitem', { name: 'Unpin', exact: true }).click();
  await expect(side.locator('.pinned-chats')).toHaveCount(0);
  await expect(fold).toBeFocused();
});

test('a failed pin write leaves the saved state intact', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: /Search & commands/ })
    .first()
    .click();
  const palette = page.getByRole('dialog', { name: 'Search & commands' });
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'spark-outpost.navigation.pins') throw new DOMException('Quota exceeded');
      write.call(this, key, value);
    };
  });
  const pin = palette.getByTitle('Pin Tickets', { exact: true });
  await pin.click();
  await expect(palette.getByRole('alert')).toHaveText('Couldn’t save pins on this device.');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
});

test('undo restores the hidden chat after archiving it from Lookout', async ({ page }) => {
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Camps' });
  const row = side.locator('li.row').filter({ hasText: 'Update role scopes' });
  await row.locator('.row-open').click();
  await expect(row).toHaveClass(/active/);
  await side.locator('.lookout-row').click();
  await row.hover();
  await row.locator('.rmenu').click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(row).toHaveClass(/active/);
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
  if (shots)
    await page.screenshot({
      path: path.join(shots, 'return-chat.png'),
      animations: 'disabled',
      clip: { x: 0, y: 0, width: 520, height: 620 },
    });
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
