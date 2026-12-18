import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { workPanel } from './permissions-kit.ts';
import {
  BUILD_REQUEST,
  card,
  chatRepo,
  type ChatRepo,
  projectChat,
  resetWithAgents,
  send,
  turnDone,
} from './project-chat-kit.ts';

let repo: ChatRepo;

test.beforeEach(async ({ page }) => {
  await resetWithAgents();
  repo = chatRepo();
  await page.setViewportSize({ width: 1400, height: 900 });
});

test.afterEach(() => repo.remove());

test("the agent's plan is approved in the Plan tab, and once approved one quiet line opens it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #build');

  const ready = card(page, /^Plan ready/);
  await expect(ready).toContainText('Plan ready · Add CSV export', { timeout: 30_000 });
  await expect(page.locator('.cstatus').getByRole('status')).toHaveText(
    'Waiting for you: plan to review',
  );
  await expect(page.locator('.plan-line')).toHaveCount(0);
  await ready.getByRole('button', { name: 'Review' }).click();
  const plan = workPanel(page).getByRole('region', { name: 'Version 1' });
  await expect(plan.getByRole('heading', { name: 'Add CSV export' })).toBeVisible();
  await expect(plan.getByRole('listitem').first()).toContainText('src/export.ts');
  await plan.getByRole('button', { name: 'Yes, manually approve edits' }).click();
  await expect(card(page, /Approve the plan\?/).getByRole('status')).toContainText(
    'Plan approved.',
  );
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });

  const line = page.getByRole('button', { name: /^Plan saved.*\. Open the plan$/ });
  await expect(line).toBeVisible({ timeout: 30_000 });
  await expect(line).toHaveText(/^Plan saved/);
  await expect(page.locator('.plan-line')).toHaveCount(1);
  const results = await new AxeBuilder({ page })
    .include('.plan-line')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  await line.focus();
  await page.keyboard.press('Enter');
  const agreed = workPanel(page).getByRole('region', { name: 'Agreed plan' });
  await expect(agreed).toBeVisible();
  await expect(agreed).toContainText('approved');
  await expect(agreed).toContainText('Claude plan mode');
  await expect(agreed.getByRole('heading', { name: 'Add CSV export' })).toBeVisible();
  await expect(workPanel(page).getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.reload();
  await expect(page.locator('.plan-line')).toHaveCount(1);
});

test('a build with no approved plan shows no Plan saved line', async ({ page }) => {
  test.setTimeout(60_000);
  await projectChat(page, repo, 'Full auto');
  await send(page, `${BUILD_REQUEST} #build`);
  await turnDone(page);
  await expect(page.locator('.plan-line')).toHaveCount(0);
  await expect(card(page, /Approve the plan\?/)).toHaveCount(0);
});
