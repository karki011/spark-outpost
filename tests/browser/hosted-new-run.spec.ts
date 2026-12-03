import { expect, test, type Page } from '@playwright/test';
import type { HostedRunView } from '../../packages/contracts/src/hosted-runs.ts';
import { resetTestDatabase } from './database.ts';
import { allowed, openAsHosted } from './hosted-support.ts';
import { seedChats } from './sidebar-seed.ts';

const TASK = 'Rename the settings page';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

type SheetRole = 'complementary' | 'dialog';

async function startRun(page: Page, role: SheetRole = 'complementary') {
  const main = page.getByRole('main', { name: 'Spark Run' });
  const opener = main.getByRole('button', { name: 'New run' });
  await opener.click();
  const form = main.getByRole(role, { name: 'New run' });
  await expect(form.getByRole('textbox', { name: 'Task' })).toBeFocused();
  await expect(form.getByRole('button', { name: 'Repository' })).toHaveText(/No repository/);
  await page.keyboard.type(TASK);
  await form.getByRole('button', { name: 'Start' }).click();
  const panel = main.getByRole(role, { name: TASK });
  await expect(panel.getByRole('list', { name: 'Conversation' })).toContainText(TASK);
  return panel;
}

async function noPageScroll(page: Page) {
  const root = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(root.scroll).toBe(root.client);
}

test('a hosted Spark starts a run, shows it and takes a follow-up @packaged', async ({ page }) => {
  const requests = await openAsHosted(page);
  const panel = await startRun(page);
  const conversation = panel.getByRole('list', { name: 'Conversation' });
  await expect(conversation.getByText('Agent')).toBeVisible({ timeout: 20_000 });

  const followUp = panel.getByRole('textbox', { name: 'Follow-up' });
  await followUp.fill('Also update the docs');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(conversation).toContainText('Also update the docs');
  await expect(followUp).toHaveValue('');

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test('Esc closes the new run form and puts focus back on New run', async ({ page }) => {
  await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main.getByRole('button', { name: 'New run' }).click();
  await expect(main.getByRole('textbox', { name: 'Task' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('complementary', { name: 'New run' })).toBeHidden();
  await expect(main.getByRole('button', { name: 'New run' })).toBeFocused();
});

function viewOf(id: string, canAct: boolean): HostedRunView {
  return {
    id,
    title: 'Fix login redirect',
    owner: 'Another Member',
    canAct,
    status: 'needs_you',
    working: true,
    entries: [
      {
        kind: 'message',
        id: 'm1',
        role: 'user',
        text: 'Fix the redirect',
        at: '2026-12-01T10:00:00Z',
      },
      { kind: 'steps', id: 's1', steps: [{ name: 'Read app.ts', done: true }], more: 0 },
    ],
    cards: [
      {
        id: '0198c0de-0000-7000-8000-0000000000c1',
        title: 'Run pnpm test',
        detail: 'pnpm test',
        answerable: canAct,
        reason: null,
      },
      {
        id: '0198c0de-0000-7000-8000-0000000000c2',
        title: 'Force push',
        detail: null,
        answerable: false,
        reason: 'This card can’t be answered here yet. Answer it in Spark Outpost.',
      },
    ],
  };
}

async function openSeededRun(page: Page, canAct: boolean) {
  await seedChats([{ title: 'Fix login redirect', run: { status: 'running' } }]);
  const answers: unknown[] = [];
  await page.route('**/api/spark-run/chats/*/view', (route) => {
    const id = new URL(route.request().url()).pathname.split('/')[4]!;
    return route.fulfill({ json: viewOf(id, canAct) });
  });
  await page.route('**/api/spark-run/chats/*/cards/*', (route) => {
    answers.push(route.request().postDataJSON());
    const id = new URL(route.request().url()).pathname.split('/')[4]!;
    return route.fulfill({ json: { ...viewOf(id, canAct), cards: [] } });
  });
  const requests = await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main
    .getByRole('list', { name: 'Runs, newest first' })
    .getByRole('button', { name: /Fix login redirect/ })
    .first()
    .click();
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await expect(panel.getByRole('list', { name: 'Tool steps' })).toContainText('Read app.ts');
  return { panel, answers, requests };
}

test('the starter answers an ordinary card, and other cards stay in Spark Outpost', async ({
  page,
}) => {
  const { panel, answers, requests } = await openSeededRun(page, true);
  const cards = panel.getByRole('list', { name: 'Waiting cards' });
  await expect(cards.getByText('Answer it in Spark Outpost.')).toBeVisible();
  await expect(cards.getByRole('button', { name: 'Allow once' })).toHaveCount(1);
  await cards.getByRole('button', { name: 'Allow once' }).click();
  await expect(cards).toBeHidden();
  expect(answers).toEqual([{ answer: 'allow' }]);
  await expect(panel.getByRole('button', { name: 'Stop' })).toBeVisible();
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

async function setWindowFocus(page: Page, focused: boolean) {
  await page.evaluate((value) => {
    document.hasFocus = () => value;
    window.dispatchEvent(new Event(value ? 'focus' : 'blur'));
  }, focused);
}

test('an open run stops asking while the window is in the background', async ({ page }) => {
  await page.clock.install();
  const { requests } = await openSeededRun(page, true);
  const viewAsks = () => requests.filter((request) => request.endsWith('/view')).length;
  await expect.poll(viewAsks).toBeGreaterThan(0);
  await setWindowFocus(page, false);
  const before = viewAsks();
  await page.clock.runFor(30_000);
  await page.clock.runFor(30_000);
  expect(viewAsks()).toBe(before);
  await setWindowFocus(page, true);
  await expect.poll(viewAsks).toBeGreaterThan(before);
});

test('someone else’s run is read-only', async ({ page }) => {
  const { panel } = await openSeededRun(page, false);
  await expect(panel.getByText('Only Another Member or an admin can change it.')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Allow once' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(panel.getByRole('textbox', { name: 'Follow-up' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Track as work item' })).toHaveCount(0);
  await expect(panel.getByRole('textbox', { name: 'Add a tag' })).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  test('the new run form and the run fit the screen', async ({ page }) => {
    await openAsHosted(page);
    const main = page.getByRole('main', { name: 'Spark Run' });
    await main.getByRole('button', { name: 'New run' }).click();
    const form = main.getByRole('dialog', { name: 'New run' });
    const start = form.getByRole('button', { name: 'Start' });
    const box = await start.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(40);
    await noPageScroll(page);
    await form.getByRole('button', { name: 'Close new run' }).click();
    const panel = await startRun(page, 'dialog');
    await expect(panel.getByRole('textbox', { name: 'Follow-up' })).toBeVisible();
    await noPageScroll(page);
  });
});
