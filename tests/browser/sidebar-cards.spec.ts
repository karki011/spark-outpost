import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import {
  seedChats,
  seedPull,
  type SeedApproval,
  type SeedChat,
  type SeedPullState,
} from './sidebar-seed.ts';
import { APP_ORIGIN } from './stub-config.ts';
import { linkPieces, type Piece } from './sub-chats-seed.ts';

const SHOTS = 'test-results/sidebar-cards';
const LEAD = 'Checkout rewrite';
const question: SeedApproval = {
  kind: 'clarify',
  title: 'Round tax per line or per order?',
  checkpoint: {
    kind: 'clarify',
    question: 'Round tax per line or per order?',
    reason: 'The old code does both.',
  },
};

const PIECES: readonly Piece[] = [
  { title: 'Cart totals service', run: { status: 'awaiting_approval' }, approval: question },
  { title: 'Checkout UI', run: { status: 'running' } },
  { title: 'E2E checkout tests', started: false },
  { title: 'Payments API v2', run: { status: 'succeeded' }, pullRequest: 412 },
  { title: 'Tax tables', run: { status: 'succeeded' } },
  { title: 'Currency rounding', run: { status: 'succeeded' } },
  { title: 'Old flags cleanup', run: { status: 'succeeded' } },
];

const STOREFRONT: readonly SeedChat[] = [
  { title: LEAD, run: { status: 'running' } },
  { title: 'Fix flaky login spec', run: { status: 'running' } },
  { title: 'Billing migration', run: { status: 'failed', error: 'Rate limit reached.' } },
  { title: 'Draft release notes' },
];

const DOCS: readonly SeedChat[] = [
  { title: 'Queue retry backoff', run: { status: 'running' } },
  { title: 'Model card retirement' },
];

const INFRA: readonly SeedChat[] = [
  { title: 'Rotate deploy keys', run: { status: 'awaiting_approval' }, approval: question },
  { title: 'Terraform plan', run: { status: 'running' } },
  { title: 'Old runbook' },
];

let base = '';

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-sidebar-cards-')));
  mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function addProject(page: Page, name: string): Promise<string> {
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), name);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  return ((await created.json()) as { id: string }).id;
}

const inProject = (chats: readonly SeedChat[], projectId: string): SeedChat[] =>
  chats.map((chat) => ({ ...chat, projectIds: [projectId] }));

async function seedSidebar(page: Page): Promise<void> {
  await resetTestDatabase({ onboarded: true });
  await openChats(page);
  const storefront = await addProject(page, 'storefront');
  const docs = await addProject(page, 'docs-site');
  const infra = await addProject(page, 'infra');
  const [lead, , , , ...pieceIds] = await seedChats([
    ...inProject(STOREFRONT, storefront),
    ...inProject(PIECES, storefront),
    ...inProject(DOCS, docs),
    ...inProject(INFRA, infra),
    { title: 'Weekend idea' },
  ]);
  await linkPieces(
    lead!,
    LEAD,
    PIECES.map((piece, index) => ({ ...piece, id: pieceIds[index]! })),
  );
  await openChats(page);
  await expect(tray(page).locator('.row')).toHaveCount(4);
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1400, height: 900 });
  await seedSidebar(page);
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Chats' });
const card = (page: Page, name: string) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: name });
const tray = (page: Page) => sidebar(page).getByRole('list', { name: `Sub-chats of ${LEAD}` });
const rowButton = (page: Page, title: string) =>
  sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${title}`) }));
const heading = (page: Page) => page.locator('header.chat-head').getByRole('heading', { level: 1 });
const markOf = (row: Locator) => row.locator('.status-mark').first();
const markX = async (row: Locator) => (await markOf(row).boundingBox())!.x;

const PULLS: readonly [string, SeedPullState, string, string][] = [
  ['Payments API v2', 'open', 'Pull request open', '--success'],
  ['Old runbook', 'draft', 'Draft pull request', '--faint'],
  ['Model card retirement', 'merged', 'Pull request merged', '--merged'],
  ['Billing migration', 'closed', 'Pull request closed', '--danger'],
];

async function seedPulls(page: Page): Promise<void> {
  for (const [index, [title, state]] of PULLS.entries()) {
    if (state !== 'open') await seedPull(title, state, 500 + index);
  }
  await page.reload();
  await openChats(page);
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include('nav.side')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const found = results.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${violation.id}: ${node.target.join(' ')} (${node.any[0]?.message ?? ''})`,
    ),
  );
  expect(found).toEqual([]);
}

async function inBothThemes(page: Page, name: string, check: boolean): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(500);
    if (check) await expectAccessible(page);
    await page.screenshot({ path: `${SHOTS}/${name}-${colorScheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
}

test('a project is a filled card with a roll-up of what its chats are doing', async ({ page }) => {
  const storefront = card(page, 'storefront');
  await expect(storefront.locator('.proj-roll')).toHaveText(
    ', 1 needs you · 3 working · 1 held · 1 ready for review · 1 stopped',
  );
  await expect(card(page, 'docs-site').locator('.proj-roll')).toHaveText(', 1 working');
  await expect(storefront.locator('.proj-head .c')).toHaveText('11');
  await expect(storefront.locator('.proj-head svg')).toHaveCount(1);
  const look = await storefront.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      fill: style.backgroundColor,
      border: style.borderTopWidth,
      outline: style.outlineStyle,
      radius: parseFloat(style.borderTopLeftRadius),
    };
  });
  expect(look.fill).not.toBe('rgba(0, 0, 0, 0)');
  expect(look.border).toBe('0px');
  expect(look.outline).toBe('none');
  expect(look.radius).toBeGreaterThan(6);
  const gap = await page.evaluate(() => {
    const [first, second] = [...document.querySelectorAll('nav .pblock')];
    return second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  for (const rail of ['::before', '::after']) {
    const drawn = await storefront
      .locator('.rows > li.row', { hasText: 'Draft release notes' })
      .evaluate((element, pseudo) => getComputedStyle(element, pseudo).content, rail);
    expect(drawn).toBe('none');
  }
  await expect(storefront.locator('.row-line, .chat-glyph, .sub-status')).toHaveCount(0);
  const sizes = await storefront.evaluate((element) => {
    const size = (selector: string) =>
      parseFloat(getComputedStyle(element.querySelector(selector)!).fontSize);
    return {
      name: size('.proj-head .nm'),
      title: size('.rows > li.row .tt'),
      roll: size('.proj-roll'),
      count: size('.proj-head .c'),
    };
  });
  expect(sizes).toEqual({ name: 14.5, title: 13, roll: 12, count: 12 });
  await inBothThemes(page, 'cards', true);
});

test('the lead chat is a tab on a tray of its sub-chats, with no fold control', async ({
  page,
}) => {
  const storefront = card(page, 'storefront');
  const tab = storefront.locator('.row-tree > .row.has-subs');
  await expect(tab.locator('.row-roll')).toHaveText(
    ', sub-chats: 1 needs you · 1 working · 1 held · 1 ready for review',
  );
  await expect(tab.locator('.sub-count')).toHaveText('7, 7 sub-chats');
  await expect(tab.locator('[aria-expanded]')).toHaveCount(0);
  await expect(sidebar(page).locator('.sub-fold')).toHaveCount(0);
  const [tabBox, trayBox] = [
    (await tab.boundingBox())!,
    (await storefront.locator('.sub-tray').boundingBox())!,
  ];
  expect(tabBox.width).toBeLessThan(trayBox.width);
  expect(Math.abs(tabBox.y + tabBox.height - trayBox.y)).toBeLessThan(1);
  const leadMark = await markX(tab);
  const plainMark = await markX(storefront.locator('.rows > li.row', { hasText: 'Billing' }));
  const subMarks = await Promise.all(
    (await tray(page).locator('.row').all()).map((row) => markX(row)),
  );
  expect(new Set(subMarks).size).toBe(1);
  expect(subMarks[0]! - leadMark).toBeGreaterThan(8);
  expect(Math.abs(leadMark - plainMark)).toBeLessThan(4);

  await rowButton(page, LEAD).click();
  await expect(heading(page)).toHaveText(LEAD);
  await expect(tab).toHaveClass(/active/);
  await expect(rowButton(page, LEAD)).toHaveAttribute('aria-current', 'page');
  await expect(tray(page).locator('.row')).toHaveCount(4);
  await inBothThemes(page, 'lead-open', false);
});

test('a folded project still lists its busy chats, and one opens from there', async ({ page }) => {
  const infra = card(page, 'infra');
  await infra.locator('.proj-head').click();
  await expect(infra.locator('.proj-head')).toHaveAttribute('aria-expanded', 'false');
  const busy = infra.getByRole('list', { name: 'Busy chats in infra' });
  await expect(busy.getByRole('button')).toHaveText([
    'Rotate deploy keys, Needs you',
    'Terraform plan, Working',
  ]);
  await expect(busy.locator('.status-mark')).toHaveCount(2);
  await expect(infra.locator('.proj-roll')).toHaveText(', 1 needs you · 1 working');
  await inBothThemes(page, 'folded', true);
  await page.reload();
  await openChats(page);
  await expect(busy.getByRole('button')).toHaveCount(2);
  await busy.getByRole('button', { name: /^Terraform plan/ }).click();
  await expect(heading(page)).toHaveText('Terraform plan');
  await card(page, 'docs-site').locator('.proj-head').click();
  await expect(
    card(page, 'docs-site').getByRole('list', { name: 'Busy chats in docs-site' }),
  ).toHaveText('Queue retry backoff, Working');
});

test('busy chats of a folded project take a chat number in the order they show', async ({
  page,
}) => {
  await card(page, 'storefront').locator('.proj-head').click();
  const infra = card(page, 'infra');
  await infra.locator('.proj-head').click();
  const busy = infra.getByRole('list', { name: 'Busy chats in infra' });
  await expect(busy.getByRole('button')).toHaveCount(2);
  await page.keyboard.down('ControlOrMeta');
  const hints = sidebar(page).locator('.row-number');
  await expect(busy.locator('.row-number')).toHaveCount(2);
  const shown = (await hints.allTextContents()).map((text) => Number(text.replace(/\D/g, '')));
  expect(shown).toEqual([...shown].sort((a, b) => a - b));
  expect(new Set(shown).size).toBe(shown.length);
  const terraform = busy.getByRole('button', { name: /^Terraform plan/ });
  const digit = (await terraform.locator('.row-number').textContent())!.replace(/\D/g, '');
  await page.keyboard.press(`Digit${digit}`);
  await page.keyboard.up('ControlOrMeta');
  await expect(heading(page)).toHaveText('Terraform plan');
});

test('finished sub-chats tuck into one row, and Show is remembered', async ({ page }) => {
  const done = sidebar(page).getByRole('button', { name: /^3 done/ });
  await expect(done).toHaveText('3 doneShow');
  await expect(done).toHaveAttribute('aria-expanded', 'false');
  await expect(tray(page).locator('.tt')).toHaveText([
    'Cart totals service',
    'Checkout UI',
    'E2E checkout tests',
    'Payments API v2',
  ]);
  await done.click();
  await expect(done).toHaveText('3 doneHide');
  await expect(tray(page).locator('.row')).toHaveCount(7);
  await page.reload();
  await openChats(page);
  await expect(tray(page).locator('.row')).toHaveCount(7);
  await expect(done).toHaveAttribute('aria-expanded', 'true');
  await done.click();
  await expect(tray(page).locator('.row')).toHaveCount(4);

  await sidebar(page).getByRole('searchbox').fill('Tax tables');
  await sidebar(page).locator('.row', { hasText: 'Tax tables' }).locator('.row-open').click();
  await sidebar(page).getByRole('searchbox').fill('');
  await expect(tray(page).locator('.tt')).toContainText(['Tax tables']);
  await expect(sidebar(page).getByRole('button', { name: /^2 done/ })).toBeVisible();
});

test('the tooltip and the accessible name carry the full status', async ({ page }) => {
  const failed = rowButton(page, 'Billing migration');
  await expect(failed).toHaveAccessibleDescription(/Stopped: rate limit reached/);
  await expect(failed).toHaveAttribute('title', /Stopped: rate limit reached/);
  await expect(markOf(failed)).toHaveAttribute('data-mark', 'stopped');
  const waiting = rowButton(page, 'Cart totals service');
  await expect(waiting).toHaveAccessibleDescription(/Needs you · Needs your input · Waiting/);
  await expect(waiting).toHaveAttribute('title', /Needs you · Needs your input · Waiting/);
  await expect(markOf(waiting)).toHaveAttribute('data-mark', 'needs');
  await expect(rowButton(page, 'E2E checkout tests')).toHaveAccessibleDescription(/Held/);
  await expect(rowButton(page, 'Payments API v2')).toHaveAttribute('title', /Ready for review/);
  await expect(rowButton(page, 'Fix flaky login spec')).toHaveAccessibleDescription(/Running/);
  const quiet = rowButton(page, 'Draft release notes');
  await expect(quiet).toHaveAccessibleName('Draft release notes');
  await expect(quiet).toHaveAccessibleDescription('Quiet');
  await expect(markOf(quiet)).toHaveAttribute('data-mark', 'quiet');
  await expect(rowButton(page, LEAD)).toHaveAccessibleName(/sub-chats: 1 needs you.*7 sub-chats/);
  await expect(rowButton(page, LEAD)).toHaveAccessibleDescription(/Running/);
  const shapes = await sidebar(page)
    .locator('.status-mark')
    .evaluateAll((marks) => {
      const drawn = new Map<string, string>();
      for (const mark of marks) {
        drawn.set(mark.getAttribute('data-mark') ?? '', mark.querySelector('svg')!.innerHTML);
      }
      return [...drawn];
    });
  expect(new Set(shapes.map(([, drawn]) => drawn)).size).toBe(shapes.length);
  expect(shapes.map(([mark]) => mark).toSorted()).toEqual([
    'done',
    'held',
    'needs',
    'quiet',
    'review',
    'stopped',
    'working',
  ]);
});

test('a chat with a pull request shows its state after the title', async ({ page }) => {
  await seedPulls(page);
  const tokenColor = (token: string) =>
    page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = `var(${name})`;
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, token);
  for (const [title, state, label, token] of PULLS) {
    const button = rowButton(page, title);
    const mark = button.getByRole('img', { name: label });
    await expect(mark).toHaveAttribute('data-pr', state);
    await expect(button).toHaveAttribute('title', new RegExp(label));
    expect(await mark.evaluate((element) => getComputedStyle(element).color)).toBe(
      await tokenColor(token),
    );
    const icon = (await mark.boundingBox())!;
    const text = (await button.locator('.tt').boundingBox())!;
    expect(icon.width).toBeLessThanOrEqual(13);
    expect(icon.x - (text.x + text.width)).toBeLessThanOrEqual(8);
    await mark.hover();
    await expect(page.getByRole('tooltip')).toHaveText(label);
  }
  const shapes = await sidebar(page)
    .locator('.row-pr')
    .evaluateAll((marks) => marks.map((mark) => mark.querySelector('svg')!.innerHTML));
  expect(new Set(shapes).size).toBe(PULLS.length);
  await inBothThemes(page, 'pull-requests', true);
});

test('rows are reached with Tab, and arrows move between a lead and its sub-chats', async ({
  page,
}) => {
  await rowButton(page, LEAD).focus();
  await page.keyboard.press('ArrowRight');
  await expect(rowButton(page, 'Cart totals service')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(rowButton(page, LEAD)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(rowButton(page, LEAD)).toBeFocused();
  await rowButton(page, 'E2E checkout tests').focus();
  const next = async (target: Locator) => {
    for (let press = 0; press < 4; press += 1) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((row) => row === document.activeElement)) return;
    }
    throw new Error('Tab did not reach the next row');
  };
  await next(rowButton(page, 'Payments API v2'));
  await next(sidebar(page).getByRole('button', { name: /^3 done/ }));
  await page.keyboard.press('Enter');
  await expect(tray(page).locator('.row')).toHaveCount(7);
  await rowButton(page, 'Payments API v2').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Payments API v2');
});

test('Increase Contrast outlines the cards and Reduce Motion stops the pulse', async ({ page }) => {
  const storefront = card(page, 'storefront');
  const pulse = () =>
    markOf(rowButton(page, 'Fix flaky login spec'))
      .locator('svg')
      .evaluate((element) => element.getAnimations().map((motion) => motion.playState));
  expect(await pulse()).toEqual(['running']);
  const title = rowButton(page, 'Fix flaky login spec').locator('.tt > span');
  expect(await title.evaluate((element) => element.getAnimations().length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await pulse()).toEqual([]);
  const outline = (target: Locator) =>
    target.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(await outline(storefront)).toBe('none');
  for (const skin of ['contrast', 'contrast-dark']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.waitForTimeout(400);
    expect(await outline(storefront)).toBe('solid');
    expect(await outline(storefront.locator('.sub-tray'))).toBe('solid');
    await expectAccessible(page);
    await page.screenshot({ path: `${SHOTS}/${skin}.png` });
  }
});

test('the cards fit a phone with touch-sized rows', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: APP_ORIGIN,
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await openChats(page);
  const open = page.getByRole('button', { name: /^(Show|Open) sidebar/ });
  if (await open.isVisible()) await open.click();
  await expect(tray(page).locator('.row')).toHaveCount(4);
  await expectNoSidewaysScroll(page);
  const heights = await sidebar(page)
    .locator('.row-open, .sub-done, .proj-head')
    .evaluateAll((targets) => targets.map((target) => target.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  await card(page, 'infra').locator('.proj-head').click();
  const busy = card(page, 'infra').getByRole('list', { name: 'Busy chats in infra' });
  const busyHeights = await busy
    .getByRole('button')
    .evaluateAll((targets) => targets.map((target) => target.getBoundingClientRect().height));
  expect(Math.min(...busyHeights)).toBeGreaterThanOrEqual(44);
  await card(page, 'infra').locator('.proj-head').click();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/phone-${colorScheme}.png` });
  }
  await context.close();
});

test('the cards in the default and warm skins', async ({ page }) => {
  const out = process.env.SIDEBAR_SHOTS;
  test.skip(!out, 'Set SIDEBAR_SHOTS to a folder to write the design screenshots');
  await page.setViewportSize({ width: 1400, height: 1000 });
  await seedPulls(page);
  const skins = [
    { name: 'light', scheme: 'light', skin: null },
    { name: 'dark', scheme: 'dark', skin: null },
    { name: 'apricot-light', scheme: 'light', skin: 'apricot' },
    { name: 'plum-dark', scheme: 'dark', skin: 'plum' },
  ] as const;
  const states = [
    { open: 'Weekend idea', suffix: '' },
    { open: 'Cart totals service', suffix: '-sub' },
    { open: LEAD, suffix: '-lead' },
  ];
  for (const { open, suffix } of states) {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await rowButton(page, open).click();
    await expect(heading(page)).toHaveText(open);
    for (const { name, scheme, skin } of skins) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.evaluate((value) => {
        if (value) document.documentElement.dataset.skin = value;
        else delete document.documentElement.dataset.skin;
      }, skin);
      await page.waitForTimeout(400);
      await sidebar(page).screenshot({ path: `${out}/sidebar-built-${name}${suffix}.png` });
    }
  }
});
