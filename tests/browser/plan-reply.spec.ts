import { randomUUID } from 'node:crypto';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { workPanel } from './permissions-kit.ts';
import {
  card,
  chatRepo,
  type ChatRepo,
  projectChat,
  resetWithAgents,
  send,
} from './project-chat-kit.ts';

let repo: ChatRepo;

test.beforeEach(async ({ page }) => {
  await resetWithAgents();
  repo = chatRepo();
  await page.setViewportSize({ width: 1400, height: 900 });
});

test.afterEach(() => repo.remove());

const headStatus = (page: Page) => page.locator('.chat-head .plan-phase');
const readyLine = (page: Page) => card(page, /^Plan ready/);
const answers = (page: Page) => workPanel(page).getByRole('group', { name: 'Answer the plan' });
const version = (page: Page, number: number) =>
  workPanel(page).getByRole('region', { name: `Version ${number}` });
const strip = (page: Page) => page.locator('.qstrip');
const queuedMessages = (page: Page) =>
  page.getByRole('list', { name: 'Queued messages' }).getByRole('listitem');
const keptRows = (page: Page) => page.locator('.kept-planning-line');
const typed = (page: Page, text: string) => page.locator('.msg.me').filter({ hasText: text });

const WILL_ASK = 'Will ask for this change when the plan is ready';
const ASKED = 'Kept planning · you asked for changes';
const KEEP_PLANNING = 'No, keep planning';
const WAITING = 'waiting for your review';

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

async function expectNoFailedLook(page: Page): Promise<void> {
  await expect(page.locator('.appr.resolved.denied')).toHaveCount(0);
  await expect(page.locator('.msg.ai .trow-word.bad')).toHaveCount(0);
  await expect(page.locator('.msg.ai').getByText('failed', { exact: true })).toHaveCount(0);
}

async function expectQuietRowsPassAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include('.kept-planning-line')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
}

test('a change typed while the agent is still planning is asked for when the plan arrives', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #planpause #build');
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });

  await send(page, 'Use tabs instead #build');
  await expect(queuedMessages(page).filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(strip(page)).toContainText(WILL_ASK);
  await shots(page, 'queued-during-planning');

  const second = version(page, 2);
  await expect(second).toContainText(WAITING, { timeout: 45_000 });
  await expect(second.getByRole('listitem').filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(typed(page, 'Use tabs instead')).toHaveCount(1);
  await expect(queuedMessages(page)).toHaveCount(0);
  await expect(keptRows(page)).toHaveText([ASKED]);
  await expect(answers(page).getByRole('button', { name: KEEP_PLANNING })).toBeVisible();

  const versions = workPanel(page).getByRole('radiogroup', { name: 'Plan version' });
  await versions.getByRole('radio', { name: 'v1' }).click();
  await expect(version(page, 1)).toContainText('not approved');
  await expect(version(page, 1).getByRole('heading', { name: 'Add CSV export' })).toBeVisible();
});

test('a change typed while a command card waits only queues, then is asked for when the plan arrives', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #plancommand #build');
  const command = card(page, /^Run /);
  await expect(command).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
    'placeholder',
    'Queue a message for when this turn ends',
  );
  await send(page, 'Use tabs instead');
  await expect(queuedMessages(page).filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(strip(page)).toContainText(WILL_ASK);
  await expect(command.getByRole('button', { name: 'Yes', exact: true })).toBeEnabled();

  await command.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(keptRows(page)).toHaveText([ASKED], { timeout: 30_000 });
  await expect(typed(page, 'Use tabs instead')).toHaveCount(1);
  await expect(queuedMessages(page)).toHaveCount(0);
  await expect(version(page, 1)).toContainText('not approved');
});

test('a queued message the user did not type in the chat answers no plan', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #planpause #build');
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });

  const chats = await page.request.get('/api/conversations');
  const [chat] = (await chats.json()) as { id: string }[];
  const spoken = await page.request.post(`/api/conversations/${chat!.id}/queue`, {
    data: { id: randomUUID(), content: 'Use tabs instead #build', origin: 'voice' },
  });
  expect(spoken.status()).toBe(201);
  await page.reload();
  await expect(queuedMessages(page).filter({ hasText: 'Spoken' })).toBeVisible();
  await expect(strip(page)).not.toContainText(WILL_ASK);

  await expect(readyLine(page)).toContainText('Plan ready', { timeout: 45_000 });
  await expect(version(page, 1)).toContainText(WAITING);
  await page.waitForTimeout(7_000);
  await expect(version(page, 1)).toContainText(WAITING);
  await expect(queuedMessages(page).filter({ hasText: 'Use tabs instead' })).toBeVisible();
  await expect(keptRows(page)).toHaveCount(0);
  await expect(typed(page, 'Use tabs instead')).toHaveCount(0);
});

test('a slash command queued while the agent is still planning answers no plan and asks for no change', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #planpause #build');
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });

  await send(page, '/review the export');
  const queued = queuedMessages(page).filter({ hasText: 'Review the export' });
  await expect(queued).toBeVisible();
  await expect(strip(page)).not.toContainText(WILL_ASK);

  await expect(readyLine(page)).toContainText('Plan ready', { timeout: 45_000 });
  await expect(version(page, 1)).toContainText(WAITING);
  await page.waitForTimeout(7_000);
  await expect(version(page, 1)).toContainText(WAITING);
  await expect(readyLine(page)).toContainText('Plan ready');
  await expect(queued).toBeVisible();
  await expect(strip(page)).not.toContainText(WILL_ASK);
  await expect(keptRows(page)).toHaveCount(0);

  await answers(page).getByRole('button', { name: KEEP_PLANNING }).click();
  await expect(queuedMessages(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(typed(page, 'review the export')).toHaveCount(1, { timeout: 30_000 });
  await expect(keptRows(page)).toHaveText(['Kept planning']);
  await expect(page.getByText(ASKED)).toHaveCount(0);
});

test('two tabs on the chat ask for a typed change once', async ({ page, context }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #planpause #build');
  await expect(headStatus(page)).toHaveText('Planning', { timeout: 30_000 });
  const other = await context.newPage();
  await other.setViewportSize({ width: 1400, height: 900 });
  await other.goto(page.url());
  await expect(other.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 30_000 });

  await send(page, 'Use tabs instead #build');
  await other.reload();

  for (const tab of [page, other]) {
    await expect(version(tab, 2)).toContainText(WAITING, { timeout: 45_000 });
    await expect(typed(tab, 'Use tabs instead')).toHaveCount(1);
    await expect(keptRows(tab)).toHaveText([ASKED]);
    await expect(queuedMessages(tab)).toHaveCount(0);
    await expect(tab.getByRole('alert')).toHaveCount(0);
    await expect(
      workPanel(tab).getByRole('radiogroup', { name: 'Plan version' }).getByRole('radio'),
    ).toHaveCount(2);
  }
});

test('a plan the user asked to revise reads as a quiet row, not a failure', async ({ page }) => {
  test.setTimeout(150_000);
  await projectChat(page, repo, 'Ask');
  await send(page, 'Add CSV export #nativeplan #planrevises #build');
  await expect(readyLine(page)).toContainText('Plan ready · Add CSV export', { timeout: 30_000 });

  await send(page, 'Use tabs instead #build');
  await expect(version(page, 2)).toContainText(WAITING, { timeout: 30_000 });
  await expect(keptRows(page)).toHaveText([ASKED]);
  await send(page, 'Add a header row #build');
  await expect(version(page, 3)).toContainText(WAITING, { timeout: 30_000 });
  await expect(keptRows(page)).toHaveText([ASKED, ASKED]);
  await expectNoFailedLook(page);
  await expectQuietRowsPassAxe(page);
  await shots(page, 'two-revisions');

  await answers(page).getByRole('button', { name: KEEP_PLANNING }).click();
  await expect(keptRows(page)).toHaveText([ASKED, ASKED, 'Kept planning'], { timeout: 30_000 });
  await expect(readyLine(page)).toHaveCount(0);
  await expectNoFailedLook(page);
  await expect(page.locator('.msg.ai').getByText('Approve Plan')).toHaveCount(0);
  const look = await keptRows(page)
    .last()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { size: style.fontSize, height: node.getBoundingClientRect().height };
    });
  expect(look.size).toBe('13px');
  expect(look.height).toBeGreaterThanOrEqual(28);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(keptRows(page)).toHaveText([ASKED, ASKED, 'Kept planning']);
  await expectNoFailedLook(page);
  await expectQuietRowsPassAxe(page);
});

test('an approved plan and a denied command keep their cards', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #plancommand #build');
  const command = card(page, /^Run /);
  await expect(command).toBeVisible({ timeout: 30_000 });
  await command.getByRole('button', { name: 'No', exact: true }).click();
  await expect(readyLine(page)).toContainText('Plan ready', { timeout: 30_000 });
  const denied = page.getByRole('region', { name: /^Command: / });
  await expect(denied.locator('.trow-word.bad')).toHaveText('denied');

  await answers(page).getByRole('button', { name: 'Yes, manually approve edits' }).click();
  await expect(page.getByText('Plan approved with exit-plan-default').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(keptRows(page)).toHaveCount(0);
  await expect(denied.locator('.trow-word.bad')).toHaveText('denied');
  await expect(page.locator('.appr.resolved').filter({ hasText: 'Plan approved.' })).toBeVisible();
});
