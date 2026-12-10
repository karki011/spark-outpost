import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { ago, inbox, pull, stubAvatars, stubInbox, type Json } from './github-page-support.ts';

const LONG_REPO = 'northwind-platform-engineering/customer-billing-and-invoicing-service';
const WIDTHS = [1280, 960, 760, 600, 480, 375];

function inRepo(repo: string, number: number, overrides: Json = {}): Json {
  return pull(String(number), {
    id: `${repo}#${number}`,
    repo,
    url: `https://github.com/${repo}/pull/${number}`,
    ...overrides,
  });
}

function ready(overrides: Json = {}): Json {
  return {
    state: 'ready',
    blockers: [],
    since: ago(3),
    checkedHeadSha: 'a1b2c3',
    checkedAt: ago(0.05),
    chatTitle: 'A long chat title that explains the invoice footer change in detail',
    stackedOn: null,
    followUpItems: 0,
    ...overrides,
  };
}

const review = (state: string) => ({ state, headSha: 'x', stale: false, posted: null });
const MINE = { mine: true, author: 'me' };

const ITEMS: Json[] = [
  inRepo(LONG_REPO, 1201, {
    title:
      'Audit: make the invoice export keep the customer timezone across every downstream report and email digest',
    unseen: true,
    comments: 14,
    labels: [
      { name: 'needs-design-review', color: 'd73a4a' },
      { name: 'backend', color: '0e8a16' },
      { name: 'priority: high', color: 'fbca04' },
      { name: 'customer-facing-and-very-long-label-name', color: '1d76db' },
    ],
    ticket: { source: 'jira', key: 'BILLING-12345', title: 'Audit', status: null, url: null },
    checks: 'failing',
    failingChecks: 3,
    conflict: true,
    author: 'a-very-long-github-username-for-testing',
    assignees: ['mira-k'],
    waitingOn: ['lee-wu', 'dana', 'imani', 'sam-kim', 'jo-park', 'ravi'],
    approvedBy: ['dana'],
  }),
  inRepo(LONG_REPO, 1202, { title: 'Audit log table', changesRequested: true, checks: 'pending' }),
  inRepo(LONG_REPO, 1203, { title: 'Draft: audit spike', draft: true, checks: null }),
  inRepo('acme/api', 7, { title: 'Audit review running', review: review('running') }),
  inRepo('acme/api', 8, { title: 'Review done', comments: 2, review: review('done') }),
  inRepo('acme/api', 9, { title: 'Review failed', review: review('failed') }),
  inRepo('acme/api', 10, { title: 'Bump vite', author: 'dependabot[bot]', authorIsBot: true }),
  inRepo('acme/web', 11, { title: 'Bump zod', author: 'dependabot[bot]', authorIsBot: true }),
  inRepo(LONG_REPO, 1300, {
    ...MINE,
    title: 'Retry webhooks with backoff and jitter for the audit pipeline',
    group: 'needs_fixes',
    checks: 'failing',
  }),
  inRepo(LONG_REPO, 1301, {
    ...MINE,
    title: 'Ready: invoice footer',
    group: 'ready_to_merge',
    conversationId: 'chat-1',
    approvedBy: ['a-very-long-reviewer-login-name-for-testing'],
    ready: ready(),
  }),
  inRepo(LONG_REPO, 1302, {
    ...MINE,
    title: 'Almost: stacked change waiting on its parent pull request to merge first',
    group: 'waiting',
    ready: ready({ state: 'almost', blockers: ['stacked'], since: null, stackedOn: 1301 }),
  }),
];

async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wide = (node: Element) => node.scrollWidth > node.clientWidth + 1;
    const found: string[] = [];
    const main = document.querySelector('main.gh');
    if (!main) return ['no GitHub page'];
    const edge = main.getBoundingClientRect();
    if (wide(document.documentElement)) found.push('document');
    for (const node of main.querySelectorAll('.gh-nav, .gh-list, .gh-row, .gh-main')) {
      if (wide(node)) found.push(`${node.className} ${node.scrollWidth}>${node.clientWidth}`);
    }
    for (const node of main.querySelectorAll('.gh-row *')) {
      const box = node.getBoundingClientRect();
      if (box.width > 0 && (box.right > edge.right + 1 || box.left < edge.left - 1)) {
        found.push(`escapes: ${node.className} "${node.textContent?.slice(0, 20)}"`);
      }
    }
    return found;
  });
}

async function expectRowsFit(page: Page, label: string) {
  expect(await overflow(page), label).toEqual([]);
  const rows = page.locator('main.gh .gh-row > .gh-main');
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    expect(box?.height ?? 0, label).toBeGreaterThanOrEqual(28);
  }
  const titles = page.locator('main.gh .gh-row .gh-title');
  for (const title of await titles.all()) {
    const box = await title.boundingBox();
    expect(box?.width ?? 0, `${label}: a title is squeezed`).toBeGreaterThan(60);
  }
}

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await stubInbox(page, inbox({ items: ITEMS }));
  await stubAvatars(page);
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
});

test('GitHub page fits every pane width without sideways scrolling', async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole('main', { name: 'GitHub' });
  const views = main.getByRole('navigation', { name: 'Pull request views' });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();
    await main.getByRole('button', { name: /Dependency updates/ }).click();
    await expectRowsFit(page, `${width} all`);

    await views.getByRole('button', { name: /^Review requested/ }).click();
    await expect(main.getByRole('button', { name: /^northwind-platform/ })).toBeVisible();
    await expectRowsFit(page, `${width} review requested`);

    await views.getByRole('button', { name: /^Ready to merge/ }).click();
    await expect(main.getByText('1 ready to merge', { exact: true })).toBeVisible();
    await expectRowsFit(page, `${width} ready to merge`);

    await views.getByRole('button', { name: /^All pull requests/ }).click();
    await main.getByRole('searchbox', { name: 'Search pull requests' }).fill('audit');
    await expect(main.locator('mark').first()).toBeVisible();
    await expectRowsFit(page, `${width} search`);
    const hit = main.locator('.gh-row .gh-label');
    await expect(hit).toHaveCount(0);
    await main.getByRole('searchbox', { name: 'Search pull requests' }).fill('backend');
    await expect(main.locator('.gh-row .gh-label')).toHaveText(['backend']);
    await expect(main.locator('.gh-row .gh-label mark')).toHaveText('backend');
    await expectRowsFit(page, `${width} label search`);
  }
});

test('a pull request row shows its facts in two lines and the author as an avatar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  const row = main.locator('.gh-row').filter({ hasText: 'make the invoice export' });
  const button = row.locator('.gh-main');
  await expect(button.locator('.gh-meta')).toContainText(
    '#1201 · customer-billing-and-invoicing-service · 1 d',
  );
  await expect(button.locator('.gh-repo-name')).toHaveAttribute('title', LONG_REPO);
  await expect(button).not.toContainText('updated');
  await expect(button.locator('.gh-signal')).toHaveText('3 failing · conflict');
  await expect(button.locator('.gh-signal')).toHaveClass(/bad/);
  await expect(button.locator('.gh-extras')).toHaveText('BILLING-12345 · 4 labels');
  await expect(button.locator('.gh-label')).toHaveCount(0);
  await expect(main.locator('.gh-row .gh-label')).toHaveCount(0);
  const calm = main.locator('.gh-row').filter({ hasText: 'Audit review running' });
  await expect(calm.locator('.gh-meta')).toContainText('Reviewing');
  await expect(calm.locator('.gh-signal, svg.gh-meta-item, .gh-meta-item > svg')).toHaveCount(0);
  await expect(
    button.getByRole('img', { name: 'Opened by a-very-long-github-username-for-testing' }),
  ).toHaveAttribute('title', 'Opened by a-very-long-github-username-for-testing');
  await expect(button).not.toContainText('a-very-long-github-username-for-testing');
  await expect(button.locator('.gh-pr-comments')).toHaveText('14 comments');
  await expect(main.locator('.gh-colhead')).toHaveCount(0);

  await button.click();
  const pane = main.getByRole('complementary', { name: /make the invoice export/ });
  const sub = pane.locator('.gh-detail-sub');
  await expect(
    sub.getByRole('img', { name: 'Opened by a-very-long-github-username-for-testing' }),
  ).toBeVisible();
  await expect(sub).not.toContainText('a-very-long-github-username-for-testing');
  await expect(
    pane
      .getByRole('img', { name: 'Waiting on lee-wu, dana, imani, sam-kim, jo-park, ravi' })
      .first(),
  ).toBeVisible();
  await expect(pane.getByRole('img', { name: 'Approved by dana' })).toHaveCount(1);
  await expect(pane.getByRole('img', { name: 'Assigned to mira-k' })).toHaveCount(1);
  await expect(pane).not.toContainText('lee-wu');
  await expect(pane.locator('.gh-people-more').first()).toHaveText('+2');
  const fallback = pane.locator('.gh-people-one[title="Waiting on lee-wu"] .mark-tile').first();
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveCSS('border-radius', '50%');
  const tile = await fallback.evaluate((node) => getComputedStyle(node).backgroundColor);
  const raise = await fallback.evaluate((node) => {
    const probe = document.createElement('span');
    probe.style.background = 'var(--raise)';
    node.parentElement!.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(tile).toBe(raise);
  await expect(pane.locator('.gh-label').first()).toBeVisible();
  await page.keyboard.press('Escape');

  const loaded = await button
    .locator('img.user-avatar')
    .evaluate((img: HTMLImageElement) => img.naturalWidth);
  expect(loaded).toBeGreaterThan(0);

  const views = main.getByRole('navigation', { name: 'Pull request views' });
  await views.getByRole('button', { name: /^Ready to merge/ }).click();
  const readyRow = main.locator('.gh-row').filter({ hasText: 'Ready: invoice footer' });
  await expect(
    readyRow.getByRole('img', { name: 'Approved by a-very-long-reviewer-login-name-for-testing' }),
  ).toBeVisible();
  await expect(readyRow).not.toContainText('a-very-long-reviewer-login-name-for-testing');
  expect(await overflow(page)).toEqual([]);
  await views.getByRole('button', { name: /^All pull requests/ }).click();

  await row.evaluate((li) => {
    const note = document.createElement('span');
    note.textContent = `Linked at /Users/someone/projects/${'deeply-nested/'.repeat(4)} · folder missing`;
    const action = document.createElement('button');
    action.className = 'btn line xs';
    action.textContent = 'Locate…';
    li.append(note, action);
  });
  expect(await overflow(page)).toEqual([]);
  const locate = row.getByRole('button', { name: 'Locate…' });
  await locate.scrollIntoViewIfNeeded();
  await expect(locate).toBeInViewport();
  const rowBox = await button.boundingBox();
  const noteBox = await row.locator('.gh-main + span').boundingBox();
  expect(noteBox!.y).toBeGreaterThanOrEqual(rowBox!.y + rowBox!.height - 1);
});
