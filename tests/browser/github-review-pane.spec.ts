import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';
import {
  PULL,
  HEAD,
  SHOTS,
  PROSE,
  DETAILED,
  review,
  stubReviews,
  firstRowStatus,
  openPane,
  expectAxeClean,
} from './github-review-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('Review now asks for a review, Stop ends it and focus stays on the button', async ({
  page,
}) => {
  const server = await stubReviews(page);
  const { block } = await openPane(page);
  await expect(block).toContainText('No review yet');
  await expect.poll(() => server.listed).toContain(PULL);

  const action = block.getByRole('button', { name: 'Review now' });
  await action.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => server.posts).toEqual([{ pull: PULL }]);
  const stop = block.getByRole('button', { name: 'Stop' });
  await expect(stop).toBeFocused();
  await expect(block.getByRole('status')).toHaveText('Queued');
  await expect(block).toContainText('By Spark PR Reviewer');

  await page.keyboard.press('Enter');
  await expect.poll(() => server.stops).toEqual(['00000000-0000-4000-8000-000000000002']);
  await expect(block.getByRole('button', { name: 'Review again' })).toBeFocused();
  await expect(block.getByRole('status')).toHaveText('Stopped');
  await expectAxeClean(page);
});

test('a running review shows Reviewing and Stop, and the row says Reviewing', async ({ page }) => {
  await stubReviews(page, {
    reviews: [review({ state: 'running', body: null, finishedAt: null })],
    summary: { state: 'running', headSha: HEAD, stale: false, posted: null },
  });
  const { main, block } = await openPane(page);
  await expect(firstRowStatus(main)).toHaveText('Reviewing');
  await expect(block.getByRole('status')).toHaveText('Reviewing');
  await expect(block.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(block.getByRole('button', { name: /Review (now|again)/ })).toHaveCount(0);
});

test('polling a running review keeps the pane scrolled and focus in place', async ({ page }) => {
  const server = await stubReviews(page, {
    reviews: [review({ state: 'running', body: null, finishedAt: null })],
  });
  await page.setViewportSize({ width: 1000, height: 420 });
  const { pane, block } = await openPane(page);
  const stop = block.getByRole('button', { name: 'Stop' });
  await stop.focus();
  const top = await pane.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return element.scrollTop;
  });
  expect(top).toBeGreaterThan(0);
  const seen = server.listed.length;
  await expect.poll(() => server.listed.length, { timeout: 10_000 }).toBeGreaterThan(seen);
  await animationsSettled(page);
  expect(await pane.evaluate((element) => element.scrollTop)).toBe(top);
  await expect(stop).toBeFocused();
});

test('a done review shows plain prose, posted link and the earlier-commit line', async ({
  page,
}) => {
  await stubReviews(page, {
    reviews: [
      review({
        headSha: 'f'.repeat(40),
        posted: [
          {
            kind: 'comment',
            url: 'https://github.com/acme/api/pull/1#pullrequestreview-9',
            at: new Date().toISOString(),
          },
        ],
      }),
    ],
    summary: { state: 'done', headSha: 'f'.repeat(40), stale: true, posted: 'comment' },
  });
  const { main, pane, block } = await openPane(page);
  await expect(firstRowStatus(main)).toHaveText('Reviewed');
  await expect(block.getByRole('status')).toHaveText('Done');
  await expect(block).toContainText('should the last attempt log at warn');
  await expect(block).toContainText('Reviewed an earlier commit');
  const link = block.getByRole('link', { name: 'View on GitHub' });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/acme/api/pull/1#pullrequestreview-9',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(pane.locator('.btn.primary')).toHaveCount(1);

  await pane.getByRole('button', { name: 'Close details' }).focus();
  const order: string[] = [];
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }
  expect(order).toEqual(expect.arrayContaining(['Review again', 'View on GitHub']));
  await expectAxeClean(page);
});

test('a done review renders headings, lists and folded details', async ({ page }) => {
  await stubReviews(page, {
    reviews: [
      review({
        body: DETAILED,
        posted: [{ kind: 'comment', url: null, at: new Date().toISOString() }],
      }),
    ],
  });
  const { block } = await openPane(page);
  await expect(block.getByRole('heading', { name: 'Summary' })).toBeVisible();
  await expect(block.getByRole('listitem')).toHaveCount(2);
  await expect(block).toContainText('Posted to GitHub');
  await expect(block.getByRole('link', { name: 'View on GitHub' })).toHaveCount(0);
  const summary = block.locator('summary', { hasText: 'Files reviewed (3)' });
  await expect(block.getByRole('table')).toBeHidden();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(block.getByRole('table')).toBeVisible();
  await expectAxeClean(page);
});

test('a failed review shows its error, and no reviewer points to Auto-review', async ({ page }) => {
  await stubReviews(page, {
    reviews: [review({ state: 'failed', body: null, error: 'The Spark could not read the diff.' })],
    reviewer: false,
  });
  const { block } = await openPane(page);
  await expect(block.getByRole('status')).toHaveText('Failed');
  await expect(block).toContainText('The Spark could not read the diff.');
  await expect(block).toContainText('Pick a reviewer in GitHub settings');
  await expect(
    block.getByRole('button', { name: /^(Review now|Review again|Stop|Open chat)$/ }),
  ).toHaveCount(0);
  await expectAxeClean(page);
});

test('the review pane fits wide, medium and narrow windows', async ({ page }) => {
  await stubReviews(page, {
    reviews: [
      review({
        body: DETAILED,
        posted: [
          {
            kind: 'comment',
            url: 'https://github.com/acme/api/pull/1#r',
            at: new Date().toISOString(),
          },
        ],
      }),
    ],
  });
  await page.emulateMedia({
    colorScheme: 'dark',
    reducedMotion: SHOTS ? 'reduce' : 'no-preference',
  });
  const { main, pane, block } = await openPane(page);
  await block.locator('summary').click();
  for (const width of [1440, 1000, 720]) {
    await page.setViewportSize({ width, height: 900 });
    if (!(await pane.isVisible())) await main.locator('.gh-main[data-id]').first().click();
    await expect(block.getByRole('table')).toBeVisible();
    await animationsSettled(page);
    const overflow = await page.evaluate(() => {
      const gap = (selector: string) => {
        const element = document.querySelector(selector)!;
        return element.scrollWidth - element.clientWidth;
      };
      return {
        page: gap('.gh'),
        list: gap('.gh-list'),
        pane: gap('.gh-detail'),
        review: gap('.gh-review'),
        document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect({ width, ...overflow }).toEqual({
      width,
      page: 0,
      list: 0,
      pane: 0,
      review: 0,
      document: 0,
    });
  }
});

test.describe('screenshots', () => {
  test.use({ deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' });

  test('review pane screenshots', async ({ page }) => {
    test.skip(!SHOTS, 'set SPARK_DESIGN_SHOTS=1 to write the design screenshots');
    await stubReviews(page, {
      reviews: [
        review({
          body: DETAILED,
          posted: [
            {
              kind: 'comment',
              url: 'https://github.com/acme/api/pull/1#r',
              at: new Date().toISOString(),
            },
          ],
        }),
      ],
      summary: { state: 'done', headSha: HEAD, stale: false, posted: 'comment' },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    const { main, pane, block } = await openPane(page);
    await expect(block.getByRole('heading', { name: 'Summary' })).toBeVisible();
    for (const [name, width] of [
      ['wide', 1440],
      ['narrow', 720],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      if (!(await pane.isVisible())) await main.locator('.gh-main[data-id]').first().click();
      await animationsSettled(page);
      await page.screenshot({ path: `docs/design/mocks/built/github-review-pane-${name}.png` });
    }
  });
});

test('a workflow review that posted nothing says so and names the workflow', async ({ page }) => {
  await stubReviews(page, {
    reviews: [review({ reviewer: { kind: 'workflow', id: 'gauntlet', name: 'The Gauntlet' } })],
    summary: { state: 'done', headSha: HEAD, stale: false, posted: null },
  });
  const { block } = await openPane(page);
  await expect(block).toContainText('By workflow The Gauntlet');
  await expect(block).toContainText(
    'Nothing posted to GitHub. The Gauntlet posts or approves only when its instructions say to',
  );
  await expect(block.getByRole('link', { name: 'View on GitHub' })).toHaveCount(0);
});

test('a review started in a chat says so, opens its chat and has no Stop', async ({ page }) => {
  await stubReviews(page, {
    reviews: [
      review({
        state: 'running',
        body: null,
        finishedAt: null,
        reviewer: { kind: 'workflow', id: 'gauntlet', name: 'The Gauntlet' },
        startedFrom: 'mention',
        chatId: '00000000-0000-4000-8000-0000000000c1',
      }),
    ],
    summary: { state: 'running', headSha: HEAD, stale: false, posted: null },
  });
  const { block } = await openPane(page);
  await expect(block).toContainText('By workflow The Gauntlet · Started from: From a chat');
  await expect(block.getByRole('button', { name: 'Open chat' })).toBeVisible();
  await expect(block.getByRole('button', { name: 'Stop' })).toHaveCount(0);
});

test('the pull request details resize by drag and keys and keep their width', async ({ page }) => {
  await stubReviews(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  const { main, pane } = await openPane(page);
  const handle = main.getByRole('separator', { name: 'Resize pull request details' });
  const list = main.getByRole('region', { name: 'Pull requests' });
  const before = (await pane.boundingBox())!.width;
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await pane.boundingBox())!.width).toBeGreaterThan(before + 60);
  const shown = (await list.boundingBox())!;
  expect((await pane.boundingBox())!.x).toBeGreaterThanOrEqual(shown.x + shown.width - 1);

  await handle.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '408');

  await page.reload();
  await main.locator('.gh-main[data-id]').first().click();
  await expect(handle).toHaveAttribute('aria-valuenow', '408');
  await page.keyboard.press('Escape');
  await expectAxeClean(page);
});

test('a finished review copies as Markdown and goes to a chat as an attachment', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await stubReviews(page, { reviews: [review()] });
  const { block } = await openPane(page);
  await block.getByRole('button', { name: 'Copy review' }).click();
  await expect(block.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(
    'Review of acme/api#1 (Retry webhook deliveries 1), by Spark PR Reviewer',
  );
  expect(copied).toContain(PROSE);

  await block.getByRole('button', { name: 'Send to chat' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toContainText(
    'Pull request acme/api#1: https://github.com/acme/api/pull/1',
  );
  await expect(page.getByText('review-pr-1.md')).toBeVisible();
});
