import { expect, test } from '@playwright/test';
import { openCommands } from './command-menu.ts';
import { resetTestDatabase } from './database.ts';
import {
  ago,
  expectAxeClean,
  openReviews,
  pull,
  review,
  rowOf,
  step,
  stubReviewsPage,
  summary,
} from './reviews-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('the GitHub command opens Reviews with its tabs and groups', async ({ page }) => {
  await stubReviewsPage(page);
  await page.goto('/');
  const item = (await openCommands(page)).getByRole('button', { name: 'GitHub', exact: true });
  await expect(item).toContainText('New activity');
  await item.click();

  const main = page.getByRole('main', { name: 'GitHub' });
  await expect(main.getByRole('heading', { level: 1, name: 'GitHub' })).toBeVisible();
  await expect(main.getByText('Wren reviews automatically')).toBeVisible();
  const tabs = main.getByRole('tablist', { name: 'Pull requests' });
  await expect(tabs.getByRole('tab', { name: /^Inbox/ })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: /^Inbox/ })).toContainText('2');
  await expect(tabs.getByRole('tab', { name: /^My PRs/ })).toContainText('2');

  const list = main.getByRole('region', { name: 'Inbox' });
  const asked = list.getByRole('region', { name: 'Needs you' });
  await expect(asked.locator('.rv-row[data-id]')).toHaveCount(2);
  await tabs.getByRole('tab', { name: /^Reviewed/ }).click();
  await expect(main.getByRole('region', { name: 'Reviewed by you' })).toContainText(
    'Old signer cleanup',
  );
  await tabs.getByRole('tab', { name: /^Inbox/ }).click();
  const first = rowOf(page, 'Rotate refresh tokens');
  await expect(first).toContainText('api #1');
  await expect(first).toContainText('sam-kim');
  await expect(first).toContainText('Partial');
  await expect(first).toContainText('1 high');
  await expect(main.getByText('Choose a pull request')).toBeVisible();

  await tabs.getByRole('tab', { name: /^My PRs/ }).click();
  const mine = main.getByRole('region', { name: 'My PRs' });
  await expect(mine.getByRole('region', { name: 'Ready to merge' })).toContainText(
    'Retry webhooks',
  );
  await expect(mine.getByRole('region', { name: 'Not ready yet' })).toContainText(
    'Move billing tokens',
  );
  await expectAxeClean(page);
});

test('a finished review shows its verdict, findings by severity and what was left out', async ({
  page,
}) => {
  const earlier = review({
    id: '00000000-0000-4000-8000-000000000009',
    headSha: '9'.repeat(40),
    body: 'No findings.',
    steps: [step()],
    finishedAt: ago(20),
  });
  const latest = review({
    posted: [
      {
        kind: 'comment',
        url: 'https://github.com/acme/api/pull/1#pullrequestreview-9',
        at: ago(0.1),
        inlineComments: 3,
      },
    ],
  });
  const server = await stubReviewsPage(page, { reviews: { 'acme/api#1': [latest, earlier] } });
  const main = await openReviews(page);
  const row = rowOf(page, 'Rotate refresh tokens');
  await expect(row).toHaveAttribute('data-new', '');
  await row.click();
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => server.seen).toEqual([{ id: 'acme/api#1', headSha: '1'.repeat(40) }]);
  await expect(row).not.toHaveAttribute('data-new', '');

  const detail = main.getByRole('article', { name: 'Rotate refresh tokens' });
  await expect(detail).toContainText('acme/api #1');
  await expect(detail).toContainText('+214 −38 in 7 files');
  const result = detail.getByRole('region', { name: 'Review result' });
  await expect(result).toContainText('Needs changes before merging');
  await expect(result).toContainText('1 high');
  await expect(result.getByRole('button', { name: 'Review again' })).toBeVisible();
  await expect(result.getByRole('link', { name: 'View on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/acme/api/pull/1',
  );

  const high = detail.getByRole('region', { name: 'High findings' });
  await expect(high).toContainText('src/auth/session.ts:88');
  await expect(high).toContainText('The refresh token is written to the log.');
  await expect(detail.getByRole('region', { name: 'Medium findings' })).toBeVisible();
  await expect(detail.getByRole('region', { name: 'Low findings' })).toBeVisible();
  await expect(detail.getByRole('region', { name: 'Not checked' })).toContainText(
    'The migration was not run against real data.',
  );
  const posted = detail.getByRole('region', { name: 'Posted to GitHub' });
  await expect(posted).toContainText('A comment with 3 inline notes');
  await expect(posted).toContainText('no approval given');

  const history = detail.getByRole('region', { name: 'Reviews of this pull request' });
  const entries = history.getByRole('button');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toHaveAttribute('aria-pressed', 'true');
  await entries.nth(1).click();
  await expect(entries.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(result).toContainText('No findings');
  await expect(detail.getByRole('region', { name: 'High findings' })).toHaveCount(0);
  await expectAxeClean(page);
});

test('Send to chat leaves a finding as an unsent draft in a new chat', async ({ page }) => {
  await stubReviewsPage(page, { reviews: { 'acme/api#1': [review()] } });
  const main = await openReviews(page);
  await rowOf(page, 'Rotate refresh tokens').click();
  const high = main.getByRole('region', { name: 'High findings' });
  await high.getByRole('button', { name: 'Send to chat' }).click();
  await expect(main).toBeHidden();
  await expect(page.locator('.composer')).toContainText('.md');
  await expect(page.locator('.msg.user')).toHaveCount(0);
});

test('a running review shows its steps, what it is doing and stops', async ({ page }) => {
  const running = review({
    state: 'running',
    body: null,
    startedAt: ago(0.02),
    finishedAt: null,
    steps: [
      step(),
      step({
        stepId: 'security',
        label: 'Security pass',
        state: 'running',
        outcome: null,
        finishedAt: null,
      }),
      step({
        stepId: 'write',
        label: 'Write up',
        state: 'waiting',
        outcome: null,
        startedAt: null,
        finishedAt: null,
      }),
    ],
  });
  const server = await stubReviewsPage(page, {
    items: [
      pull('1', {
        title: 'Rotate refresh tokens',
        review: summary({
          state: 'running',
          counts: null,
          notChecked: 0,
          outcome: null,
          step: { at: 2, of: 3 },
        }),
      }),
    ],
    reviews: { 'acme/api#1': [running] },
    live: {
      steps: [
        {
          stepId: 'security',
          activity: [
            { name: 'Read `src/auth/session.ts`', done: true, kind: 'read', at: 40_000 },
            { name: 'Ran `pnpm test auth`', done: false, kind: 'execute', at: null },
          ],
        },
      ],
      text: '[High] src/auth/session.ts:88 The refresh token is written to the log.',
    },
  });
  const main = await openReviews(page);
  const row = rowOf(page, 'Rotate refresh tokens');
  await expect(row).toContainText('Reviewing');
  await expect(row).toContainText('step 2 of 3');
  await row.click();

  const card = main.getByRole('region', { name: 'Review in progress' });
  await expect(card).toContainText('Wren is reviewing');
  await expect(card.getByRole('timer', { name: 'Elapsed time' })).toHaveText(/^\d+:\d\d$/);
  const steps = card.locator('.rv-step');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText('Done');
  await expect(steps.nth(1)).toContainText('Working');
  await expect(steps.nth(2)).toContainText('Waiting');
  const feed = card.getByRole('list', { name: 'What Security pass is doing' });
  await expect(feed.getByRole('listitem')).toHaveCount(2);
  await expect(feed).toContainText('pnpm test auth');
  await expect(main.getByRole('region', { name: 'Findings so far' })).toContainText(
    'The refresh token is written to the log.',
  );
  await expectAxeClean(page);

  await card.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => server.stops).toEqual([running.id]);
  await expect(main.getByRole('region', { name: 'Review result' })).toContainText(
    'The review was stopped',
  );
});

test('Review now starts a review of a pull request that has none', async ({ page }) => {
  const server = await stubReviewsPage(page);
  const main = await openReviews(page);
  await rowOf(page, 'Add audit log table').click();
  const card = main.getByRole('region', { name: 'Review', exact: true });
  await expect(card).toContainText('Not reviewed yet');
  await card.getByRole('button', { name: 'Review now' }).click();
  await expect.poll(() => server.started).toEqual([{ pull: 'acme/api#2' }]);
  await expect(main.getByRole('region', { name: 'Review in progress' })).toContainText(
    'Wren will review soon',
  );
});

test('without a reviewer Review now asks who reviews and opens the settings', async ({ page }) => {
  await stubReviewsPage(page, {
    settings: { reviewer: null, reviewerName: null, autoReview: false, repos: [] },
  });
  const main = await openReviews(page);
  await expect(main.getByText('reviews automatically')).toHaveCount(0);
  await rowOf(page, 'Add audit log table').click();
  await main.getByRole('button', { name: 'Choose who reviews…' }).click();
  await expect(main.getByRole('complementary', { name: 'Review settings' })).toBeVisible();
});

test('Reviews asks to connect GitHub when it is not connected', async ({ page }) => {
  await stubReviewsPage(page, { connected: false, items: [] });
  const main = await openReviews(page);
  await expect(
    main.getByRole('heading', { name: 'Connect GitHub to review pull requests' }),
  ).toBeVisible();
  await expect(main.getByRole('textbox')).toHaveCount(0);
});
