import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { workPanel } from './permissions-kit.ts';
import {
  allowEdit,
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

const headStatus = (page: Page) => page.locator('.chat-head .plan-phase');
const rowStatus = (page: Page) => page.locator('.row.active .row-line .plan-phase');
const planningLine = (page: Page) => page.locator('.planning-line');
const planTab = (page: Page) => workPanel(page).getByRole('tab', { name: 'Plan' });
const planCard = (page: Page) => card(page, /Approve the plan\?/);

async function expectPlanning(page: Page): Promise<void> {
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });
  await expect(planningLine(page)).toHaveText(
    'Planning started. No files change until you approve the plan.',
  );
}

test('a long plan is read in the Plan tab while its card keeps the answers', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #plandraft #planpause #longplan #plancommand #build');

  await expectPlanning(page);
  await expect(rowStatus(page)).toHaveText('Planning · no files change');
  await expect(page.locator('.row.active')).toHaveClass(/st-running/);
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  const draft = workPanel(page).getByRole('region', { name: 'Draft' });
  await expect(draft).toContainText('the agent is writing');
  await expect(draft.getByRole('heading', { name: 'Add CSV export' })).toBeVisible();
  await expect(draft).toContainText('still reading the report code');
  await expect(workPanel(page).getByRole('radiogroup', { name: 'Plan version' })).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.closest('#work-panel') === null)).toBe(
    true,
  );
  await page.screenshot({ path: testInfo.outputPath('planning.png') });

  await expect(card(page, /^Run /)).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expectPlanning(page);
  await planTab(page).click();
  await expect(workPanel(page).getByRole('region', { name: 'Draft' })).toBeVisible();
  await workPanel(page).getByRole('tab', { name: 'Links' }).click();

  await card(page, /^Run /).getByRole('button', { name: 'Yes', exact: true }).click();

  const approval = planCard(page);
  await expect(approval).toContainText('wrote a plan and wants to start building', {
    timeout: 30_000,
  });
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(rowStatus(page)).toHaveText('Plan ready · needs you');
  await expect(page.locator('.row.active')).toHaveClass(/st-asking/);
  await expect(planningLine(page)).toHaveCount(1);
  await expect(approval.getByRole('region', { name: 'Proposed plan' })).toHaveCount(0);
  await expect(approval).toContainText('Add CSV export to every report · 15 lines.');
  await expect(workPanel(page).getByRole('tab', { name: 'Links' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const open = approval.getByRole('button', { name: 'Open plan' });
  await open.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(open).toBeFocused();
  expect(await open.evaluate((button) => getComputedStyle(button).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  const review = workPanel(page).getByRole('region', { name: 'Version 1' });
  await expect(review).toContainText('waiting for your review');
  await expect(
    review.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(review.getByRole('listitem').first()).toContainText('Add CSV export to report 1');
  await page.screenshot({ path: testInfo.outputPath('plan-ready.png') });
  const results = await new AxeBuilder({ page })
    .include('.plan-pane')
    .include('.appr-plan-pointer')
    .include('.chat-head .plan-phase')
    .include('.planning-line')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  await page.reload();
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(planCard(page).getByRole('button', { name: 'Open plan' })).toBeVisible();

  await planCard(page).getByRole('button', { name: 'Yes, manually approve edits' }).click();
  await expect(planCard(page).getByRole('status')).toContainText('Plan approved.');
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(headStatus(page)).toHaveCount(0);
  await expect(planningLine(page)).toHaveCount(1);
  await planTab(page).click();
  const agreed = workPanel(page).getByRole('region', { name: 'Agreed plan' });
  await expect(agreed).toContainText('version 1');
  await expect(agreed).toContainText('Claude plan mode');
  await page.screenshot({ path: testInfo.outputPath('agreed.png') });

  await page.reload();
  await expect(planningLine(page)).toHaveCount(1);
  await expect(headStatus(page)).toHaveCount(0);
  await planTab(page).click();
  await expect(workPanel(page).getByRole('region', { name: 'Agreed plan' })).toBeVisible();
});

test('a short plan keeps the whole card, and earlier versions stay readable', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Tidy the notes #build');
  await allowEdit(page);
  await turnDone(page);
  await expect(planTab(page)).toHaveCount(0);
  await workPanel(page).getByRole('tab', { name: 'Cost' }).click();

  await send(page, 'Add CSV export #planmode #build');
  const approval = planCard(page);
  const shown = approval.getByRole('region', { name: 'Proposed plan' });
  await expect(shown.getByRole('heading', { name: 'Add CSV export' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(approval.getByRole('button', { name: 'Open plan' })).toHaveCount(0);
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => document.activeElement?.closest('#work-panel') === null)).toBe(
    true,
  );
  await approval.getByRole('button', { name: 'No, keep planning' }).click();
  await expect(page.getByText('Kept planning (reject).').first()).toBeVisible({ timeout: 30_000 });
  await expect(headStatus(page)).toHaveCount(0);

  await workPanel(page).getByRole('tab', { name: 'Links' }).click();
  await send(page, 'Try again #planmode #build');
  await expect(planCard(page).last().getByRole('region', { name: 'Proposed plan' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(workPanel(page).getByRole('tab', { name: 'Links' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await planTab(page).click();
  await expect(workPanel(page).getByRole('region', { name: 'Version 2' })).toContainText(
    'waiting for your review',
  );

  const versions = workPanel(page).getByRole('radiogroup', { name: 'Plan version' });
  const latest = versions.getByRole('radio', { name: 'v2' });
  await expect(latest).toHaveAttribute('aria-checked', 'true');
  await latest.focus();
  await page.keyboard.press('ArrowLeft');
  const first = versions.getByRole('radio', { name: 'v1' });
  await expect(first).toBeFocused();
  expect(await first.evaluate((radio) => getComputedStyle(radio).outlineStyle)).not.toBe('none');
  const earlier = workPanel(page).getByRole('region', { name: 'Version 1' });
  await expect(earlier).toContainText('not approved');
  await expect(earlier.getByRole('textbox')).toHaveCount(0);
});

test('Open plan shows the card’s plan while the Work panel loads, and with a retry when it fails', async ({
  page,
}) => {
  test.setTimeout(120_000);
  let failing = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/tasks\/[^/]+$/, async (route) => {
    await held;
    if (failing) return route.fulfill({ status: 500, body: '{}' });
    return route.continue();
  });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');

  const approval = planCard(page);
  const openPlan = approval.getByRole('button', { name: 'Open plan' });
  await expect(openPlan).toBeVisible({ timeout: 30_000 });
  await openPlan.click();
  const fromCard = workPanel(page).getByRole('region', { name: 'Plan', exact: true });
  await expect(fromCard).toContainText('waiting for your review');
  await expect(
    fromCard.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(workPanel(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);

  failing = true;
  release();
  await expect(workPanel(page).getByRole('alert')).toContainText('Couldn’t load the plan.', {
    timeout: 30_000,
  });
  await expect(
    fromCard.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();

  failing = false;
  await workPanel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(workPanel(page).getByRole('region', { name: 'Version 1' })).toContainText(
    'waiting for your review',
  );
  await expect(workPanel(page).getByRole('alert')).toHaveCount(0);
});
