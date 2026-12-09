import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';

type Json = Record<string, unknown>;

interface Reviewer {
  kind: 'spark' | 'workflow';
  id: string;
}

type Level = 'off' | 'review' | 'comment' | 'approve';

interface Settings {
  reviewer: Reviewer | null;
  reviewerName: string | null;
  defaultLevel: Level;
  repos: { repo: string; level: Level }[];
}

const OFF: Settings = {
  reviewer: null,
  reviewerName: null,
  defaultLevel: 'off',
  repos: [],
};

const FLOW = { id: 'deep-review', name: 'Deep review' };
const SHOTS = process.env.SPARK_DESIGN_SHOTS === '1';

function pull(id: string, repo = 'acme/api'): Json {
  return {
    id: `${repo}#${id}`,
    url: `https://github.com/${repo}/pull/${id}`,
    repo,
    number: Number(id),
    title: `Retry webhook deliveries ${id}`,
    author: 'sam-kim',
    authorIsBot: false,
    mine: false,
    group: 'review_requested',
    draft: false,
    checks: 'passing',
    failingChecks: 0,
    conflict: false,
    behind: false,
    openThreads: null,
    changesRequested: false,
    approvedBy: [],
    waitingOn: [],
    headSha: id.repeat(40),
    updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    createdAt: new Date(Date.now() - 7_200_000).toISOString(),
    headRef: `feature-${id}`,
    baseRef: 'main',
    labels: [],
    assignees: [],
    comments: 0,
    bodyPreview: '',
    additions: 12,
    deletions: 3,
    changedFiles: 2,
    projectId: null,
    conversationId: null,
    ticket: null,
    unseen: false,
    updatedSinceSeen: false,
  };
}

async function createSpark(page: Page): Promise<string> {
  const response = await page.request.post('/api/teammates', {
    data: { name: 'PR Reviewer', role: 'Reviews pull requests' },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function stubPage(page: Page, sparkId: string, start: Partial<Settings> = {}) {
  const names: Record<string, string> = {
    [`spark:${sparkId}`]: 'PR Reviewer',
    [`workflow:${FLOW.id}`]: FLOW.name,
  };
  const server = { state: { ...OFF, ...start }, puts: [] as Json[], failNext: false };
  const inbox = {
    connected: true,
    login: 'me',
    windowDays: 14,
    fetchedAt: new Date().toISOString(),
    items: [pull('1'), pull('2'), pull('3', 'acme/web')],
    repos: ['acme/api'],
    problems: [],
  };
  await page.route(/\/api\/github\/inbox(\?.*)?$/, (route) => route.fulfill({ json: inbox }));
  await page.route(/\/api\/workflows$/, (route) =>
    route.fulfill({
      json: {
        workflows: [
          {
            ...FLOW,
            stages: [[{ stepId: 'check', sparkId }], [{ stepId: 'sum', sparkId }]],
            problems: 0,
          },
        ],
      },
    }),
  );
  await page.route('**/api/github/review-settings', (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: server.state });
    const body = route.request().postDataJSON() as Settings;
    server.puts.push(body as unknown as Json);
    if (server.failNext) {
      server.failNext = false;
      return route.fulfill({ status: 503, json: { error: 'GitHub settings are busy.' } });
    }
    const reviewerName = body.reviewer ? names[`${body.reviewer.kind}:${body.reviewer.id}`]! : null;
    server.state = { ...body, reviewerName };
    return route.fulfill({ json: server.state });
  });
  return server;
}

async function openGithub(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.locator('.gh-main[data-id]').first()).toBeVisible();
  return main;
}

const gear = (page: Page) => page.getByRole('button', { name: 'GitHub settings', exact: true });
const sheet = (page: Page) => page.getByRole('complementary', { name: 'GitHub settings' });
const status = (page: Page) => page.locator('.ar-status');
type LevelName = 'Off' | 'Review' | 'Comment' | 'Approve';
const levelGroup = (page: Page, repo: string) =>
  sheet(page).getByRole('radiogroup', { name: `Auto-review for ${repo}`, exact: true });
const levelRadio = (page: Page, repo: string, name: LevelName) =>
  levelGroup(page, repo).getByRole('radio', { name, exact: true });

async function pickLevel(page: Page, repo: string, name: LevelName) {
  await levelRadio(page, repo, name).click();
}

async function openSheet(page: Page) {
  await gear(page).click();
  await expect(sheet(page)).toBeVisible();
  return sheet(page);
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('repositories stay closed until a reviewer is picked, then take a level each', async ({
  page,
}) => {
  const sparkId = await createSpark(page);
  const server = await stubPage(page, sparkId);
  await openGithub(page);
  await expect(status(page)).toHaveText('Auto-review off');

  await gear(page).focus();
  await page.keyboard.press('Enter');
  const panel = sheet(page);
  await expect(panel).toBeVisible();
  await expect(page.locator('[aria-modal="true"]')).toHaveCount(0);
  await expect(gear(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('heading', { name: 'GitHub settings' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Close GitHub settings' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    panel.getByRole('listbox', { name: 'Review with' }).getByRole('option', { name: 'None' }),
  ).toBeFocused();
  await expect(panel.getByText('Pick a Spark or workflow to review with first.')).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Auto-review for/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Add Pip, the code reviewer' })).toHaveCount(0);

  const list = panel.getByRole('listbox', { name: 'Review with' });
  await expect(list.getByRole('group', { name: 'Sparks' })).toContainText('PR Reviewer');
  await expect(list.getByRole('group', { name: 'Workflows' })).toContainText('Deep review2 steps');
  await list.getByRole('option', { name: 'PR Reviewer' }).click();
  await expect(list.getByRole('option', { name: 'PR Reviewer' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const rows = panel.locator('.ar-repo:not(.ar-repo-default)');
  await expect(rows).toHaveText([/acme\/apiCheckout/, /acme\/webDiff only/]);
  await pickLevel(page, 'acme/web', 'Approve');
  await expect(levelRadio(page, 'acme/web', 'Approve')).toBeChecked();
  await expect(status(page)).toHaveText('Auto-review in 1 repository');
  await pickLevel(page, 'All other repositories', 'Review');
  await expect(status(page)).toHaveText('Auto-review on');

  const reviewer = { kind: 'spark', id: sparkId };
  await expect
    .poll(() => server.puts)
    .toEqual([
      { reviewer, defaultLevel: 'off', repos: [] },
      { reviewer, defaultLevel: 'off', repos: [{ repo: 'acme/web', level: 'approve' }] },
      { reviewer, defaultLevel: 'review', repos: [{ repo: 'acme/web', level: 'approve' }] },
    ]);

  await list.getByRole('option', { name: 'None' }).click();
  await expect
    .poll(() => server.puts.at(-1))
    .toEqual({ reviewer: null, defaultLevel: 'off', repos: [{ repo: 'acme/web', level: 'off' }] });
  await expect(panel.getByRole('button', { name: /^Auto-review for/ })).toHaveCount(0);
  await expect(status(page)).toHaveText('Auto-review off');

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(gear(page)).toBeFocused();
});

test('settings open over the list, which keeps its width, and a pull request swaps them out', async ({
  page,
}) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId, {
    reviewer: { kind: 'spark', id: sparkId },
    reviewerName: 'PR Reviewer',
  });
  const main = await openGithub(page);
  const list = main.locator('.gh-list');
  await expect(list).toBeVisible();
  const panel = await openSheet(page);
  const listBox = (await list.boundingBox())!;
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.x).toBeLessThan(listBox.x + listBox.width);
  expect(panelBox.x + panelBox.width).toBeGreaterThanOrEqual(listBox.x + listBox.width - 1);

  await main
    .locator('.gh-main[data-id]')
    .first()
    .click({ position: { x: 24, y: 12 } });
  await expect(panel).toHaveCount(0);
  await expect(main.getByRole('complementary', { name: /Retry webhook deliveries/ })).toBeVisible();
  await expect(gear(page)).toHaveAttribute('aria-expanded', 'false');

  await gear(page).click();
  await expect(sheet(page)).toBeVisible();
  await gear(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(gear(page)).toBeFocused();
});

test('the reviewer list keeps one tab stop after arrows and a click', async ({ page }) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId);
  await openGithub(page);
  const panel = await openSheet(page);
  const list = panel.getByRole('listbox', { name: 'Review with' });
  await list.getByRole('option', { name: 'None' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(list.getByRole('option', { name: /^PR Reviewer/ })).toBeFocused();
  await list.getByRole('option', { name: /^Deep review/ }).click();
  await expect(list.locator('[role="option"][tabindex="0"]')).toHaveCount(1);
  await expect(list.locator('[role="option"][tabindex="0"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('with no Spark or workflow, Add Pip makes the reviewer and picks it', async ({ page }) => {
  await page.route(/\/api\/workflows$/, (route) => route.fulfill({ json: { workflows: [] } }));
  const settings = { state: { ...OFF } as Settings, puts: [] as Json[] };
  await page.route(/\/api\/github\/inbox(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        connected: true,
        login: 'me',
        windowDays: 14,
        fetchedAt: new Date().toISOString(),
        items: [pull('1')],
        problems: [],
      },
    }),
  );
  await page.route('**/api/github/review-settings', (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: settings.state });
    const body = route.request().postDataJSON() as Settings;
    settings.puts.push(body as unknown as Json);
    settings.state = { ...body, reviewerName: body.reviewer ? 'Pip' : null };
    return route.fulfill({ json: settings.state });
  });
  await openGithub(page);
  const panel = await openSheet(page);
  await panel.getByRole('button', { name: 'Add Pip, the code reviewer' }).focus();
  await page.keyboard.press('Enter');
  const pip = panel
    .getByRole('listbox', { name: 'Review with' })
    .getByRole('option', { name: /^Pip/ });
  await expect(pip).toHaveAttribute('aria-selected', 'true');
  await expect(pip).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+Tab');
  await expect(panel.getByRole('button', { name: 'Close GitHub settings' })).toBeFocused();
  await expect(levelGroup(page, 'acme/api')).toBeVisible();
  await expect.poll(() => settings.puts.at(-1)?.['defaultLevel']).toBe('off');
});

test('past 12 repositories the list scrolls and can be searched', async ({ page }) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId, {
    reviewer: { kind: 'spark', id: sparkId },
    reviewerName: 'PR Reviewer',
  });
  const items = Array.from({ length: 15 }, (_, index) =>
    pull(String(index + 1), `acme/repo-${index + 1}`),
  );
  await page.route(/\/api\/github\/inbox(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        connected: true,
        login: 'me',
        windowDays: 14,
        fetchedAt: new Date().toISOString(),
        items,
        problems: [],
      },
    }),
  );
  await openGithub(page);
  const panel = await openSheet(page);
  const list = panel.locator('.ar-repo-list');
  await expect(list.locator('.ar-repo')).toHaveCount(15);
  const sizes = await list.evaluate((element) => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
  }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client);
  await expect(panel.locator('.ar-repo-default')).toBeVisible();

  const search = panel.getByRole('searchbox', { name: 'Filter repositories' });
  await search.fill('repo-12');
  await expect(list.locator('.ar-repo')).toHaveText([/acme\/repo-12/]);
  await search.fill('nothing');
  await expect(list).toContainText('No repository matches.');
  await expect(search).toBeFocused();
  await expect(panel.locator('.ar-find')).toHaveCSS('box-shadow', /rgb/);
});

test('with 12 or fewer repositories there is no search or scroll', async ({ page }) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId, {
    reviewer: { kind: 'spark', id: sparkId },
    reviewerName: 'PR Reviewer',
  });
  await openGithub(page);
  const panel = await openSheet(page);
  await expect(panel.getByRole('searchbox', { name: 'Filter repositories' })).toHaveCount(0);
  await expect(panel.locator('.ar-repo-list')).not.toHaveAttribute('data-scroll');
});

test('a failed save rolls the level back and says why', async ({ page }) => {
  const sparkId = await createSpark(page);
  const server = await stubPage(page, sparkId, {
    reviewer: { kind: 'spark', id: sparkId },
    reviewerName: 'PR Reviewer',
  });
  await openGithub(page);
  await openSheet(page);
  server.failNext = true;
  await pickLevel(page, 'acme/api', 'Comment');
  await expect(sheet(page).getByRole('alert')).toHaveText(
    'Couldn’t save: GitHub settings are busy.',
  );
  await expect(levelRadio(page, 'acme/api', 'Off')).toBeChecked();

  await pickLevel(page, 'acme/api', 'Comment');
  await expect(levelRadio(page, 'acme/api', 'Comment')).toBeChecked();
  await expect(sheet(page).getByRole('alert')).toHaveCount(0);
});

test('Settings → GitHub shows the same values as the sheet', async ({ page }) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId, {
    reviewer: { kind: 'workflow', id: FLOW.id },
    reviewerName: FLOW.name,
    repos: [{ repo: 'acme/api', level: 'comment' }],
  });
  await openGithub(page);
  await expect(status(page)).toHaveText('Auto-review in 1 repository');
  const panel = await openSheet(page);
  await expect(panel.getByRole('switch', { name: 'Follow up on pull requests' })).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Last 14 days' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  if (SHOTS) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: 'docs/design/mocks/built/github-settings-sheet.png' });
  }
  await panel.getByRole('button', { name: 'GitHub account…' }).click();
  await expect(panel).toHaveCount(0);

  const search = page.getByRole('combobox', { name: 'Search settings' });
  await search.fill('repositories');
  const option = page
    .getByRole('listbox', { name: 'Matching settings' })
    .getByRole('option', { name: /^Repositories/ })
    .first();
  await expect(option).toContainText('GitHub');
  await search.press('Enter');
  const settings = page.getByRole('dialog', { name: 'GitHub' });
  await expect(settings.locator('.set-row[data-found]')).toContainText('Repositories');
  await expect(
    settings.getByRole('listbox', { name: 'Review with' }).getByRole('option', {
      name: 'Deep review',
    }),
  ).toHaveAttribute('aria-selected', 'true');
  const api = settings.getByRole('radiogroup', { name: 'Auto-review for acme/api' });
  await expect(api.getByRole('radio', { name: 'Comment' })).toHaveAttribute('aria-checked', 'true');
  await api.getByRole('radio', { name: 'Off' }).click();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(status(page)).toHaveText('Auto-review off');
});

test('the sheet fits wide, medium, narrow and phone widths', async ({ page }) => {
  const sparkId = await createSpark(page);
  await stubPage(page, sparkId, {
    reviewer: { kind: 'spark', id: sparkId },
    reviewerName: 'PR Reviewer',
    defaultLevel: 'review',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const main = await openGithub(page);
  for (const width of [1440, 1000, 720, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(main.locator('.ar-status')).toBeVisible({ visible: width > 720 });
    await openSheet(page);
    const box = (await sheet(page).boundingBox())!;
    const page_ = (await main.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.x).toBeGreaterThanOrEqual(page_.x);
    expect(box.x + box.width).toBeLessThanOrEqual(page_.x + page_.width + 1);
    const overflow = await page.evaluate(() => {
      const body = document.querySelector('.gh-settings-body')!;
      return {
        sheet: body.scrollWidth - body.clientWidth,
        document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect({ width, ...overflow }).toEqual({ width, sheet: 0, document: 0 });
    const heights = await sheet(page)
      .locator('.ar-repo')
      .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
    expect(Math.max(...heights)).toBeLessThan(52);
    if (SHOTS && (width === 1440 || width === 390)) {
      await page.screenshot({ path: `docs/design/mocks/built/github-settings-sheet-${width}.png` });
    }
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the settings sheet passes axe in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const sparkId = await createSpark(page);
    await stubPage(page, sparkId, {
      reviewer: { kind: 'spark', id: sparkId },
      reviewerName: 'PR Reviewer',
      defaultLevel: 'review',
    });
    await openGithub(page);
    await openSheet(page);
    const audit = await new AxeBuilder({ page }).include('.gh-settings').analyze();
    expect(audit.violations).toEqual([]);
  });
}
