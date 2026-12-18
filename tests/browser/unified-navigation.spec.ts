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
    await capture(page, 'drawer-' + width);
    await side.getByRole('button', { name: 'New chat', exact: true }).click();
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
    await expect(page.getByText('Without a project', { exact: true })).toBeVisible();
    if (width < 640) {
      const panel = page.getByRole('dialog', { name: 'Camp folders' });
      await expect.poll(async () => (await panel.boundingBox())?.width).toBe(width);
      const bounds = await panel.boundingBox();
      expect(bounds?.x).toBe(0);
      expect(bounds!.y + bounds!.height).toBeCloseTo(844, 0);
    }
    await capture(page, 'picker-' + width);
    await page.getByText('Without a project', { exact: true }).click();
    await drawer();
    await side.getByRole('button', { name: /Search & commands/ }).click();
    const palette = page.getByRole('dialog', { name: 'Search & commands' });
    await expect(palette).toBeVisible();
    await capture(page, 'search-' + width);
    await palette.getByTitle('Pin Tickets', { exact: true }).click();
    await palette.getByRole('button', { name: 'Close' }).click();
    await drawer();
    await side.getByRole('button', { name: 'Tickets', exact: true }).click();
    await expect(page.locator('.chat-surface')).toBeHidden();
    await drawer();
    await side.getByRole('button', { name: 'Unpin Tickets' }).click();
    await side.getByRole('button', { name: 'New chat', exact: true }).click();
    await expect(choose).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+n');
    await expect(page.getByText('Without a project', { exact: true })).toBeVisible();
  });
}

test('keyboard commands search, pin and open a session, then create a chat', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.at-open').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Search & commands' });
  const input = palette.getByRole('textbox');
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
    await row.locator('.row-open').focus();
    await page.keyboard.press('Tab');
    await expect(row.locator('.quick-pin')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(side.locator('.pinned-chats')).toHaveCount(pinned ? 1 : 0);
    await expect(row.locator('.row-open')).toBeFocused();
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
  await row.locator('.quick-pin').click();
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await row.locator('.row-open').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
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
