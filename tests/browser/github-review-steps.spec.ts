import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import type { Json } from './github-review-support.ts';
import { HEAD, review, stubReviews, openPane } from './github-review-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('a partial workflow review shows each step, what was not checked and what Spark refused', async ({
  page,
}) => {
  const step = (stepId: string, label: string, extra: Json = {}) => ({
    stepId,
    label,
    state: 'succeeded',
    outcome: 'done',
    notChecked: [],
    refused: [],
    ...extra,
  });
  await stubReviews(page, {
    reviews: [
      review({
        reviewer: { kind: 'workflow', id: 'gauntlet', name: 'The Gauntlet' },
        steps: [
          step('triage', 'Triage'),
          step('architect', 'Architect', {
            outcome: 'partial',
            notChecked: ['calls into acme/ledger'],
            refused: [
              {
                what: 'spark_research_repo acme/ledger',
                reason: 'your GitHub sign-in can’t reach it',
              },
            ],
          }),
          step('publish', 'Publish'),
        ],
      }),
    ],
    summary: { state: 'done', headSha: HEAD, stale: false, posted: null },
  });
  const { block } = await openPane(page);
  await expect(block.getByRole('status')).toHaveText('Partial');
  const steps = block.getByRole('list', { name: 'Review steps' });
  const rows = steps.locator(':scope > li');
  await expect(rows).toHaveCount(3);
  const architect = rows.filter({ hasText: 'Architect' });
  await expect(architect).toContainText('Partial');
  await expect(architect).toContainText('Not checked');
  await expect(architect).toContainText('calls into acme/ledger');
  await expect(architect).toContainText('Refused by Spark');
  await expect(architect).toContainText('your GitHub sign-in can’t reach it');
});

const lookStep = (extra: Json = {}) => ({
  stepId: 'look',
  label: 'Look',
  state: 'succeeded',
  outcome: 'done',
  notChecked: [],
  refused: [],
  ...extra,
});

test('a single done step still shows what it did not check and what Spark refused', async ({
  page,
}) => {
  await stubReviews(page, {
    reviews: [
      review({
        steps: [
          lookStep({
            notChecked: ['the Windows build'],
            refused: [{ what: 'pnpm build', reason: 'a review only reads' }],
          }),
        ],
      }),
    ],
    summary: { state: 'done', headSha: HEAD, stale: false, posted: null },
  });
  const { block } = await openPane(page);
  const steps = block.getByRole('list', { name: 'Review steps' });
  await expect(steps).toContainText('the Windows build');
  const refusal = steps.locator('.wf-run-refused > li').first();
  await expect(refusal).toContainText('pnpm build');
  await expect(refusal).not.toHaveCSS('display', 'grid');
});

test('a single plainly done step shows no step list', async ({ page }) => {
  await stubReviews(page, {
    reviews: [review({ steps: [lookStep()] })],
    summary: { state: 'done', headSha: HEAD, stale: false, posted: null },
  });
  const { block } = await openPane(page);
  await expect(block.getByRole('status')).toBeVisible();
  await expect(block.getByRole('list', { name: 'Review steps' })).toHaveCount(0);
});
