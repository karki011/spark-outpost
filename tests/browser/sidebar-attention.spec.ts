import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { seedChats, type SeedApproval } from './sidebar-seed.ts';
import { openChats } from './navigation.ts';

const SHOTS = process.env.WAIT_SHOTS ?? '';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const row = (page: Page, title: string) =>
  sidebar(page).getByRole('listitem').filter({ hasText: title });

const LONG_MESSAGE = Array.from(
  { length: 60 },
  (_, index) => `Line ${index + 1} of the brief.`,
).join('\n\n');

const runTests: SeedApproval = { kind: 'execute', title: 'Run tests', command: 'pnpm test' };
const editFormat: SeedApproval = {
  kind: 'edit',
  title: 'Edit format.ts',
  paths: ['/work/app/src/format.ts'],
};
const question: SeedApproval = {
  kind: 'clarify',
  title: 'How should this be handled?',
  checkpoint: { kind: 'clarify', question: 'How should this be handled?', reason: 'Unclear.' },
};

async function shot(page: Page, skin: string) {
  if (!SHOTS) return;
  await page.evaluate((value) => {
    document.documentElement.dataset.skin = value;
    document.documentElement.dataset.scrollbars = 'classic';
  }, skin);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/wait-${skin}.png` });
}

test('rows say whether a chat wants permission, input, or a review', async ({ page }) => {
  await seedChats([
    { title: 'Current chat' },
    { title: 'Run the suite', run: { status: 'awaiting_approval' }, approval: runTests },
    { title: 'Tidy the formatter', run: { status: 'awaiting_approval' }, approval: editFormat },
    { title: 'Pick a heading', run: { status: 'awaiting_approval' }, approval: question },
    { title: 'Ship the notes', run: { status: 'succeeded' }, unread: true },
    { title: 'Mock fetch', run: { status: 'failed', error: 'Rate limit reached.' } },
    ...Array.from({ length: 16 }, (_, index) => ({
      title: `Earlier chat ${index + 1}`,
      minutesAgo: 60 + index,
    })),
  ]);
  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText('Current chat');

  await expect(row(page, 'Run the suite')).toHaveClass(/st-permission/);
  await expect(row(page, 'Run the suite').locator('.row-open')).toHaveAttribute(
    'title',
    /Asking permission/,
  );
  await expect(row(page, 'Pick a heading')).toHaveClass(/st-asking/);
  await expect(row(page, 'Pick a heading').locator('.row-open')).toHaveAttribute(
    'title',
    /Needs your input/,
  );
  for (const title of ['Run the suite', 'Tidy the formatter', 'Pick a heading']) {
    await expect(row(page, title).locator('.row-open')).toHaveAccessibleDescription(
      /New: Waiting for you$/,
    );
  }

  await expect(row(page, 'Ship the notes')).toHaveClass(/st-done/);
  await expect(row(page, 'Ship the notes').locator('.row-open')).toHaveAccessibleDescription(
    /, not opened yet$/,
  );
  await expect(row(page, 'Mock fetch')).toHaveClass(/st-error/);
  await expect(sidebar(page).locator('.sub')).toHaveCount(0);

  await expect(
    page
      .getByRole('navigation', { name: 'Camps' })
      .getByRole('button', { name: /^Lookout/ })
      .locator('.workspace-count'),
  ).toHaveText('3');
  await expect(page).toHaveTitle('(3) Spark Outpost');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon-waiting.svg');
  await expect(sidebar(page).getByRole('button', { name: /^3 chats need you/ })).toBeVisible();
  await shot(page, 'graphite');
  await shot(page, 'apricot');
  await shot(page, 'contrast');
});

test('the attention card jumps to the waiting card in that chat', async ({ page }) => {
  await seedChats([
    { title: 'Current chat' },
    {
      title: 'Deploy the site',
      message: LONG_MESSAGE,
      run: { status: 'awaiting_approval' },
      approval: { kind: 'execute', title: 'Deploy', command: 'pnpm deploy' },
    },
  ]);
  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText('Current chat');
  await expect(page).toHaveTitle('(1) Spark Outpost');

  const attention = sidebar(page).getByRole('button', {
    name: 'Deploy the site needs your permission Fake provider wants to run pnpm deploy',
  });
  await attention.click();
  await expect(page.locator('.chat-title')).toHaveText('Deploy the site');
  const approval = page.getByRole('group', { name: /^Run .+\?$/ });
  await expect(approval).toBeInViewport();
  await expect(approval).toHaveClass(/flash/);
  await expect(attention).not.toBeVisible();
});

test('several waiting chats open into a list, and each one jumps to its chat', async ({ page }) => {
  await seedChats([
    { title: 'Current chat' },
    { title: 'Run the suite', run: { status: 'awaiting_approval' }, approval: runTests },
    { title: 'Pick a heading', run: { status: 'awaiting_approval' }, approval: question },
  ]);
  await openChats(page);
  const summary = sidebar(page).getByRole('button', { name: '2 chats need you', exact: true });
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  await summary.click();
  await expect(summary).toHaveAttribute('aria-expanded', 'true');
  const list = sidebar(page).getByRole('list', { name: 'Chats waiting for you' });
  await expect(list.getByRole('button')).toHaveText([
    'Run the suite needs your permissionFake provider wants to run pnpm test',
    'Pick a heading needs your inputJev has a question',
  ]);
  await list.getByRole('button', { name: /^Pick a heading/ }).click();
  await expect(page.locator('.chat-title')).toHaveText('Pick a heading');
  await expect(
    sidebar(page).getByRole('button', {
      name: 'Run the suite needs your permission Fake provider wants to run pnpm test',
    }),
  ).toBeVisible();
});

test('each chat row shows a mark for its state, the same after a reload', async ({ page }) => {
  await seedChats([
    { title: 'Current chat' },
    { title: 'Quiet chat' },
    { title: 'Run the suite', run: { status: 'awaiting_approval' }, approval: runTests },
  ]);
  await openChats(page);
  const mark = (title: string) => row(page, title).locator('.row-open > .status-mark');
  await expect(mark('Quiet chat')).toBeHidden();
  await expect(row(page, 'Quiet chat').locator('.chat-face')).toBeVisible();
  await expect(mark('Quiet chat')).toHaveAttribute('data-mark', 'quiet');
  await expect(mark('Run the suite')).toHaveAttribute('data-mark', 'needs');
  await expect(row(page, 'Run the suite').locator('.row-open')).toHaveAccessibleDescription(
    /New: Waiting for you$/,
  );
  await page.reload();
  await expect(mark('Quiet chat')).toHaveAttribute('data-mark', 'quiet');
  await expect(mark('Run the suite')).toHaveAttribute('data-mark', 'needs');
  const box = await mark('Quiet chat').boundingBox();
  const waiting = await mark('Run the suite').boundingBox();
  expect([box?.width, box?.height]).toEqual([12, 12]);
  expect([waiting?.width, waiting?.height]).toEqual([12, 12]);
});

test('the selected title keeps the hover accent after the pointer leaves', async ({ page }) => {
  await seedChats([
    { title: 'Checkout rewrite', run: { status: 'running' } },
    { title: 'Tax tables', run: { status: 'succeeded' } },
    { title: 'Draft release notes' },
  ]);
  await openChats(page);
  for (const [skin, title] of [
    ['apricot', 'Checkout rewrite'],
    ['dark', 'Tax tables'],
  ] as const) {
    await page.evaluate((skin) => {
      document.documentElement.dataset.skin = skin;
    }, skin);
    const selected = row(page, title);
    await selected.locator('.row-open').click();
    await expect(selected).toHaveClass(/active/);
    await page.mouse.move(0, 0);
    const accent = await selected.evaluate(
      (el) => getComputedStyle(el, '::before').backgroundColor,
    );
    await expect(selected.locator('.tt > span')).toHaveCSS('color', accent);
    await expect(selected).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    if (SHOTS) await sidebar(page).screenshot({ path: `${SHOTS}/selected-${skin}.png` });
    const other = row(page, 'Draft release notes');
    await other.hover();
    await expect(other.locator('.tt > span')).toHaveCSS('color', accent);
    await expect(selected.locator('.tt > span')).toHaveCSS('color', accent);
  }
});
