import { expect, test, type Page } from '@playwright/test';
import type { HostedRunView, NewRunOptions } from '../../packages/contracts/src/hosted-runs.ts';
import { resetTestDatabase } from './database.ts';
import { allowed, openAsHosted } from './hosted-support.ts';
import { seedChats } from './sidebar-seed.ts';

const TITLE = 'Rename the settings page';
const BRANCH = 'spark/rename-the-settings-page-0198c0de';
const PULL = 'https://github.com/acme/app/pull/42';
const OPTIONS: NewRunOptions = {
  canStart: true,
  reason: null,
  repositories: [{ id: 'github.com/acme/app', name: 'acme/app' }],
  agents: [],
};

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

function viewOf(id: string, publish: HostedRunView['publish'] = 'pull_request'): HostedRunView {
  return {
    id,
    title: TITLE,
    owner: 'Test Member',
    canAct: true,
    startedByYou: true,
    status: 'done',
    working: false,
    publish,
    branch: null,
    pull: null,
    entries: [
      {
        kind: 'message',
        id: 'm1',
        role: 'user',
        askedBy: 'you',
        text: TITLE,
        at: '2026-12-03T10:00:00Z',
      },
      {
        kind: 'message',
        id: 'm2',
        role: 'assistant',
        askedBy: null,
        text: 'Renamed it and moved the old file.',
        at: '2026-12-03T10:02:00Z',
      },
      {
        kind: 'publish',
        id: 'publish-r1',
        result: {
          outcome: 'published',
          line: `Pushed ${BRANCH} (3f9a1c2e) and opened pull request #42.`,
          branch: BRANCH,
          commit: '3f9a1c2e'.padEnd(40, '0'),
          pull: { number: 42, url: PULL },
        },
      },
    ],
    cards: [],
  };
}

async function openForm(page: Page) {
  await page.route('**/api/spark-run/new-run', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: OPTIONS }) : route.fallback(),
  );
  const requests = await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main.getByRole('button', { name: 'New run' }).click();
  return { main, requests };
}

async function openRun(page: Page) {
  await seedChats([{ title: TITLE, run: { status: 'succeeded' } }]);
  const choices: unknown[] = [];
  await page.route('**/api/spark-run/chats/*/view', (route) => {
    const id = new URL(route.request().url()).pathname.split('/')[4]!;
    return route.fulfill({ json: viewOf(id) });
  });
  await page.route('**/api/spark-run/chats/*/publish', (route) => {
    const body = route.request().postDataJSON() as { publish: 'keep' | 'pull_request' };
    choices.push(body);
    const id = new URL(route.request().url()).pathname.split('/')[4]!;
    return route.fulfill({ json: viewOf(id, body.publish) });
  });
  const requests = await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main
    .getByRole('list', { name: 'Runs, newest first' })
    .getByRole('button', { name: new RegExp(TITLE) })
    .first()
    .click();
  return { main, choices, requests };
}

test('a run on a repository picks what happens when it finishes', async ({ page }) => {
  const sent: { repositoryId: string | null; publish: string }[] = [];
  await page.route('**/api/spark-run/new-run', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 500, json: { error: 'Not this time.' } });
  });
  const { main, requests } = await openForm(page);
  const form = main.getByRole('complementary', { name: 'New run' });
  await expect(form.getByRole('button', { name: 'When it finishes' })).toHaveCount(0);
  await form.getByRole('textbox', { name: 'Task' }).fill(TITLE);
  await form.getByRole('button', { name: 'Repository' }).click();
  await page.getByRole('menuitemradio', { name: /acme\/app/ }).click();
  const choice = form.getByRole('button', { name: 'When it finishes' });
  await expect(choice).toHaveText(/Open a pull request/);
  await choice.click();
  await page.keyboard.press('ArrowDown');
  await page.getByRole('menuitemradio', { name: /Keep changes on the server/ }).click();
  await expect(choice).toHaveText(/Keep changes on the server/);
  await form.getByRole('button', { name: 'Start' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ repositoryId: 'github.com/acme/app', publish: 'keep' });
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test('an open run shows what was published, with the pull request as a link', async ({ page }) => {
  const { main, choices, requests } = await openRun(page);
  const panel = main.getByRole('complementary', { name: TITLE });
  const conversation = panel.getByRole('list', { name: 'Conversation' });
  await expect(conversation.getByText('Published')).toBeVisible();
  await expect(conversation).toContainText(
    `Pushed ${BRANCH} (3f9a1c2e) and opened pull request #42.`,
  );
  const link = conversation.getByRole('link', { name: 'Pull request #42' });
  await expect(link).toHaveAttribute('href', PULL);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
  const choice = panel.getByRole('button', { name: 'When it finishes' });
  await expect(choice).toHaveText(/Open a pull request/);
  await choice.click();
  await page.getByRole('menuitemradio', { name: /Keep changes on the server/ }).click();
  await expect(choice).toHaveText(/Keep changes on the server/);
  expect(choices).toEqual([{ publish: 'keep' }]);
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the choice and the result line fit, with a touch-sized link', async ({ page }) => {
    const { main } = await openRun(page);
    const panel = main.getByRole('dialog', { name: TITLE });
    const link = panel.getByRole('link', { name: 'Pull request #42' });
    await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const choice = panel.getByRole('button', { name: 'When it finishes' });
    const box = (await choice.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(widths.scroll).toBe(widths.client);
  });
});
