import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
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
const readyLine = (page: Page) => card(page, /^Plan ready/);
const answers = (page: Page) => workPanel(page).getByRole('group', { name: 'Answer the plan' });
const APPROVE = 'Yes, manually approve edits';
const KEEP_PLANNING = 'No, keep planning';

const SHOTS = process.env.PLAN_SHOTS ?? '';

async function shots(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

const panelWidth = async (page: Page) =>
  Math.round((await workPanel(page).boundingBox())?.width ?? 0);

async function expectPlanning(page: Page): Promise<void> {
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });
  await expect(planningLine(page)).toHaveText(
    'Planning started. No files change until you approve the plan.',
  );
}

async function expectFocusRing(button: Locator): Promise<void> {
  await button.focus();
  await button.page().keyboard.press('Shift+Tab');
  await button.page().keyboard.press('Tab');
  await expect(button).toBeFocused();
  expect(await button.evaluate((node) => getComputedStyle(node).outlineStyle)).not.toBe('none');
}

const focusOutsideWorkPanel = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('#work-panel') === null);

test('the Plan tab opens when planning starts, and the plan is approved there', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planread #planpause #build');

  await expectPlanning(page);
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  const writing = workPanel(page).getByRole('region', { name: 'Plan', exact: true });
  await expect(writing).toHaveAttribute('aria-busy', 'true');
  await expect(writing.getByRole('status')).toHaveText('The agent is writing the plan');
  await expect(answers(page)).toHaveCount(0);
  expect(await focusOutsideWorkPanel(page)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('writing.png'), animations: 'disabled' });
  await shots(page, 'plan-writing');

  const line = readyLine(page);
  await expect(line).toContainText('Plan ready · Add CSV export', { timeout: 30_000 });
  await expect(planCard(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Proposed plan' })).toHaveCount(0);
  await expect(line.getByRole('button')).toHaveText(['Review']);
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(page.locator('.cstatus').getByRole('status')).toHaveText(
    'Waiting for you: plan to review',
  );

  const review = workPanel(page).getByRole('region', { name: 'Version 1' });
  await expect(review).toContainText('waiting for your review');
  await expect(review.getByRole('heading', { name: 'Add CSV export' })).toBeVisible();
  await expect(answers(page).getByRole('button')).toHaveText([
    APPROVE,
    'Other ways to approve',
    KEEP_PLANNING,
  ]);
  await page.screenshot({ path: testInfo.outputPath('plan-ready-answers.png') });
  await line.screenshot({ path: testInfo.outputPath('chat-line.png') });
  const results = await new AxeBuilder({ page })
    .include('.plan-pane')
    .include('.plan-ready-line')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  const approve = answers(page).getByRole('button', { name: APPROVE });
  await expectFocusRing(approve);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(answers(page)).toHaveCount(0);
  await expect(readyLine(page)).toHaveCount(0);
  await expect(planCard(page).getByRole('status')).toContainText('Plan approved.');
  await expect(headStatus(page)).toHaveCount(0);
  const agreed = workPanel(page).getByRole('region', { name: 'Agreed plan' });
  await expect(agreed).toContainText('version 1');
  await expect(agreed).toContainText('Claude plan mode');
});

test('a long plan is read and answered in the Plan tab, through a reload', async ({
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
  expect(await focusOutsideWorkPanel(page)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('planning.png') });

  await expect(card(page, /^Run /)).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expectPlanning(page);
  await planTab(page).click();
  await expect(workPanel(page).getByRole('region', { name: 'Draft' })).toBeVisible();
  await workPanel(page).getByRole('tab', { name: 'Links' }).click();

  await card(page, /^Run /).getByRole('button', { name: 'Yes', exact: true }).click();

  const line = readyLine(page);
  await expect(line).toContainText('Plan ready · Add CSV export to every report', {
    timeout: 30_000,
  });
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(rowStatus(page)).toHaveText('Plan ready · needs you');
  await expect(page.locator('.row.active')).toHaveClass(/st-asking/);
  await expect(planningLine(page)).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Proposed plan' })).toHaveCount(0);
  await expect(workPanel(page).getByRole('tab', { name: 'Links' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const open = line.getByRole('button', { name: 'Review' });
  await expectFocusRing(open);
  await page.keyboard.press('Enter');
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  const review = workPanel(page).getByRole('region', { name: 'Version 1' });
  await expect(review).toContainText('waiting for your review');
  await expect(
    review.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(review.getByRole('listitem').first()).toContainText('Add CSV export to report 1');
  await expect(answers(page).getByRole('button', { name: APPROVE })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('plan-ready.png') });
  const results = await new AxeBuilder({ page })
    .include('.plan-pane')
    .include('.plan-ready-line')
    .include('.chat-head .plan-phase')
    .include('.planning-line')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  await page.reload();
  await expect(headStatus(page)).toHaveText('Plan ready');
  await readyLine(page).getByRole('button', { name: 'Review' }).click();
  await answers(page).getByRole('button', { name: APPROVE }).click();
  await expect(planCard(page).getByRole('status')).toContainText('Plan approved.');
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(headStatus(page)).toHaveCount(0);
  await expect(planningLine(page)).toHaveCount(1);
  const agreed = workPanel(page).getByRole('region', { name: 'Agreed plan' });
  await expect(agreed).toContainText('version 1');
  await expect(agreed).toContainText('Claude plan mode');
  await expect(answers(page)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('agreed.png') });

  await page.reload();
  await expect(planningLine(page)).toHaveCount(1);
  await expect(headStatus(page)).toHaveCount(0);
  await planTab(page).click();
  await expect(workPanel(page).getByRole('region', { name: 'Agreed plan' })).toBeVisible();
});

test('Keep planning from the Plan tab, then Review from the chat with the Work panel closed', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Tidy the notes #build');
  await allowEdit(page);
  await turnDone(page);
  await expect(planTab(page)).toHaveCount(0);
  await workPanel(page).getByRole('tab', { name: 'Cost' }).click();

  await send(page, 'Add CSV export #planmode #build');
  await expect(readyLine(page)).toContainText('Plan ready · Add CSV export', { timeout: 30_000 });
  await expect(headStatus(page)).toHaveText('Plan ready');
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  expect(await focusOutsideWorkPanel(page)).toBe(true);
  await expect(workPanel(page).getByRole('region', { name: 'Version 1' })).toContainText(
    'waiting for your review',
  );
  await answers(page).getByRole('button', { name: KEEP_PLANNING }).click();
  await expect(page.getByText('Kept planning (reject).').first()).toBeVisible({ timeout: 30_000 });
  await expect(headStatus(page)).toHaveCount(0);
  await expect(answers(page)).toHaveCount(0);
  await expect(readyLine(page)).toHaveCount(0);
  await expect(workPanel(page).getByRole('region', { name: 'Version 1' })).toContainText(
    'not approved',
  );

  await workPanel(page).getByRole('button', { name: 'Hide work panel' }).click();
  await expect(workPanel(page)).not.toHaveClass(/\bon\b/);
  await send(page, 'Try again #planmode #build');
  const line = readyLine(page);
  await expect(line).toBeVisible({ timeout: 30_000 });
  await expect(workPanel(page)).not.toHaveClass(/\bon\b/);
  await line.getByRole('button', { name: 'Review' }).click();
  await expect(workPanel(page)).toHaveClass(/\bon\b/);
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(workPanel(page).getByRole('region', { name: 'Version 2' })).toContainText(
    'waiting for your review',
  );
  await expect(answers(page).getByRole('button', { name: APPROVE })).toBeVisible();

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
  await expect(answers(page)).toHaveCount(0);
});

const messageBox = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const queuedMessages = (page: Page) =>
  page.getByRole('list', { name: 'Queued messages' }).getByRole('listitem');
const PLAN_PLACEHOLDER = 'Ask for changes to the plan';
const TYPE_HINT = 'Or type what to change in the message box.';

test('a message typed while the plan waits keeps planning and brings the next version', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #build');
  await expect(readyLine(page)).toContainText('Plan ready · Add CSV export', { timeout: 30_000 });
  await expect(messageBox(page)).toHaveAttribute('placeholder', PLAN_PLACEHOLDER);
  await expect(answers(page).getByText(TYPE_HINT)).toBeVisible();
  await shots(page, 'plan-reply-waiting');

  await send(page, 'Use tabs instead #build');
  await expect(page.getByText('Kept planning (reject).').first()).toBeVisible({ timeout: 30_000 });
  const second = workPanel(page).getByRole('region', { name: 'Version 2' });
  await expect(second).toContainText('waiting for your review', { timeout: 30_000 });
  await expect(second.getByRole('listitem').filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(page.locator('.msg.me').filter({ hasText: 'Use tabs instead' })).toHaveCount(1);
  await expect(queuedMessages(page)).toHaveCount(0);
  await expect(answers(page).getByText(TYPE_HINT)).toBeVisible();
  await shots(page, 'plan-reply-version-2');

  await answers(page).getByRole('button', { name: APPROVE }).click();
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(workPanel(page).getByText(TYPE_HINT)).toHaveCount(0);
  await expect(messageBox(page)).not.toHaveAttribute('placeholder', PLAN_PLACEHOLDER);
  await expect(workPanel(page).getByRole('region', { name: 'Agreed plan' })).toContainText(
    'version 2',
  );
});

test('a message typed while a command waits only queues, and a queued one answers no plan', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #plancommand #planrevises #build');
  const command = card(page, /^Run /);
  await expect(command).toBeVisible({ timeout: 30_000 });
  await expect(messageBox(page)).toHaveAttribute(
    'placeholder',
    'Queue a message for when this turn ends',
  );
  await send(page, 'Use tabs instead');
  await expect(queuedMessages(page).filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(command.getByRole('button', { name: 'Yes', exact: true })).toBeEnabled();

  await command.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(readyLine(page)).toContainText('Plan ready', { timeout: 30_000 });
  await expect(messageBox(page)).toHaveAttribute('placeholder', PLAN_PLACEHOLDER);
  await expect(queuedMessages(page).filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(workPanel(page).getByRole('region', { name: 'Version 1' })).toContainText(
    'waiting for your review',
  );
  await expect(page.getByText('Kept planning')).toHaveCount(0);
});

test('the plan fills the Work panel on the Plan tab, wider, with its bar pinned', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 460 });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Tidy the notes #build');
  await allowEdit(page);
  await turnDone(page);
  const panel = workPanel(page);
  const chatBlock = panel.getByRole('heading', { name: /^(This chat|To-do)$/ });
  const autonomy = panel.getByRole('button', { name: /^Spark autonomy/ });
  const footer = panel.getByRole('button', { name: 'Audit this session' });
  const handle = page.getByRole('separator', { name: 'Resize work panel' });
  await panel.getByRole('tab', { name: 'Cost' }).click();
  await handle.focus();
  await page.keyboard.press('Home');
  await expect.poll(() => panelWidth(page)).toBe(340);
  await expect(chatBlock).toBeVisible();
  await expect(autonomy).toBeVisible();

  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => panelWidth(page)).toBe(528);
  await expect(page.getByRole('navigation', { name: 'Chats' })).toBeVisible();
  await page.setViewportSize({ width: 1600, height: 460 });
  await expect.poll(() => panelWidth(page)).toBe(640);
  await expect(chatBlock).toBeHidden();
  await expect(autonomy).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(panel.getByRole('list', { name: 'Waiting for you' })).toHaveCount(0);
  await expect(panel.getByRole('tab', { name: 'Links' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Hide work panel' })).toBeVisible();
  await shots(page, 'plan-full-top');

  const bar = panel.getByText('waiting for your review');
  const approve = answers(page).getByRole('button', { name: APPROVE });
  const text = panel.getByRole('group', { name: 'Plan text' });
  const lineWidth = await text.locator('.plan-doc').evaluate((doc) => doc.clientWidth);
  expect(lineWidth).toBeLessThanOrEqual(640);
  const range = await text.evaluate((node) => node.scrollHeight - node.clientHeight);
  expect(range).toBeGreaterThan(100);
  await text.evaluate((node, top) => (node.scrollTop = top), range);
  await expect(text.getByRole('listitem').first()).not.toBeInViewport();
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(approve).toBeInViewport({ ratio: 1 });
  await expect(planTab(page)).toBeInViewport({ ratio: 1 });
  await shots(page, 'plan-full-scrolled');
  const results = await new AxeBuilder({ page })
    .include('#work-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  const thread = page.locator('.thread');
  const threadRange = await thread.evaluate((node) => node.scrollHeight - node.clientHeight);
  expect(threadRange).toBeGreaterThan(40);
  const middle = 20;
  await thread.evaluate((node, top) => (node.scrollTop = top), middle);
  const threadTop = () => thread.evaluate((node) => node.scrollTop);

  await panel.getByRole('tab', { name: 'Links' }).click();
  await expect.poll(() => panelWidth(page)).toBe(340);
  expect(await threadTop()).toBe(middle);
  await expect(chatBlock).toBeVisible();
  await expect(autonomy).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Waiting for you' })).toContainText('Approve');

  await planTab(page).click();
  await expect.poll(() => panelWidth(page)).toBe(640);
  expect(await threadTop()).toBe(middle);
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => panelWidth(page)).toBe(624);
  await panel.getByRole('tab', { name: 'Links' }).click();
  await expect.poll(() => panelWidth(page)).toBe(340);
  await planTab(page).click();
  await expect.poll(() => panelWidth(page)).toBe(624);

  await text.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await approve.click();
  await expect(planCard(page).getByRole('status')).toContainText('Plan approved.', {
    timeout: 30_000,
  });
  await expect(answers(page)).toHaveCount(0);
});

test('with Reduce Motion the Work panel changes width for the plan at once', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1600, height: 900 });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => panelWidth(page)).toBe(640);
  await workPanel(page).getByRole('tab', { name: 'Links' }).click();
  expect(await panelWidth(page)).toBe(432);
  await planTab(page).click();
  expect(await panelWidth(page)).toBe(640);
});

test('choosing the Plan tab in the overlay Work panel keeps focus on the tab', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 1000, height: 800 });
  await readyLine(page).getByRole('button', { name: 'Review' }).click();
  const links = workPanel(page).getByRole('tab', { name: 'Links' });
  await links.click();
  await expect(links).toBeFocused();
  await planTab(page).click();
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(planTab(page)).toBeFocused();
});

test('the Spark autonomy row in the rail leaves the Plan tab and focuses the setting', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 2000, height: 1100 });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await readyLine(page).getByRole('button', { name: 'Review' }).click();
  await expect(planTab(page)).toHaveAttribute('aria-selected', 'true');
  await workPanel(page).getByRole('button', { name: 'Hide work panel' }).click();
  await page
    .getByRole('region', { name: 'Chat context' })
    .getByRole('button', { name: /^Spark autonomy: / })
    .click();
  await expect(workPanel(page).getByRole('tab', { name: 'Links' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(workPanel(page).getByRole('radio', { checked: true })).toBeFocused();
});

test('on a phone the plan stays on its card with the answers', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await page.setViewportSize({ width: 390, height: 844 });
  await send(page, 'Add CSV export #planmode #longplan #build');

  const approval = planCard(page);
  await expect(approval).toContainText('wrote a plan and wants to start building', {
    timeout: 30_000,
  });
  await expect(
    approval
      .getByRole('region', { name: 'Proposed plan' })
      .getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(readyLine(page)).toHaveCount(0);
  await expect(approval.getByRole('button', { name: 'Review' })).toHaveCount(0);
  await approval.getByRole('button', { name: KEEP_PLANNING }).click();
  await expect(page.getByText('Kept planning (reject).').first()).toBeVisible({ timeout: 30_000 });
});

test('Review shows the plan with its answers while the Work panel loads, and after it fails', async ({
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

  const review = readyLine(page).getByRole('button', { name: 'Review' });
  await expect(review).toBeVisible({ timeout: 30_000 });
  await review.click();
  const fromCard = workPanel(page).getByRole('region', { name: 'Plan', exact: true });
  await expect(fromCard).toContainText('waiting for your review');
  await expect(
    fromCard.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(answers(page).getByRole('button', { name: APPROVE })).toBeVisible();
  await expect(workPanel(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);

  failing = true;
  release();
  await expect(workPanel(page).getByRole('alert')).toContainText('Couldn’t load the plan.', {
    timeout: 30_000,
  });
  await expect(
    fromCard.getByRole('heading', { name: 'Add CSV export to every report' }),
  ).toBeVisible();
  await expect(answers(page).getByRole('button', { name: KEEP_PLANNING })).toBeVisible();

  failing = false;
  await workPanel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(workPanel(page).getByRole('region', { name: 'Version 1' })).toContainText(
    'waiting for your review',
  );
  await expect(workPanel(page).getByRole('alert')).toHaveCount(0);
  await answers(page).getByRole('button', { name: APPROVE }).click();
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
});
