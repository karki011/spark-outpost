import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  SPARK_ACTION_OPTION,
  REMEMBER_PROVIDERS,
  threadActionLabels,
  threadActionQuestion,
  type PlannedThread,
  type StartThreadsAction,
} from '../../packages/contracts/src/index.ts';
import { openChats } from './navigation.ts';
import { resetWithAgents } from './project-chat-kit.ts';
import { seedChats } from './sidebar-seed.ts';

const SHOT = process.env.THREADS_CARD_SHOT ?? '';
const PROJECT = 'storefront';
const PARENT = 'Checkout rewrite';
const SKINS = { light: 'apricot', dark: 'graphite' } as const;

let base = '';
let parentId = '';
let pieces: PlannedThread[] = [];

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-threads-card-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

function planned(project: PlannedThread['project']): PlannedThread[] {
  const piece = (title: string, task: string, extra: Partial<PlannedThread>): PlannedThread => ({
    conversationId: randomUUID(),
    title,
    task,
    project,
    provider: 'claude',
    agentName: 'Claude',
    model: 'opus[1m]',
    effort: 'high',
    agentMode: 'default',
    level: 'full-auto',
    sameAsParent: true,
    stackedOn: null,
    startsAfter: [],
    ...extra,
  });
  const api = piece('Payments API v2', 'Build the payments/v2 client behind a flag.', {});
  const totals = piece('Cart totals service', 'Move cart totals behind totals/.', {
    model: 'sonnet',
    effort: 'medium',
    sameAsParent: false,
  });
  const ui = piece('Checkout UI', 'Rebuild the checkout form on the v2 client.', {
    stackedOn: api.conversationId,
  });
  const tests = piece('E2E checkout tests', 'Cover the whole checkout end to end.', {
    startsAfter: [api.conversationId, totals.conversationId, ui.conversationId],
  });
  return [api, totals, ui, tests];
}

test.beforeEach(async ({ page }, info) => {
  const mixed = info.title.startsWith('Cross-provider');
  if (mixed)
    await page.route('**/usage/plan-limits', (route) =>
      route.fulfill({
        json: {
          plans: [
            {
              provider: 'claude',
              windows: [
                {
                  window: 'five_hour',
                  usedPercent: 42,
                  limited: false,
                  observedAt: new Date().toISOString(),
                  resetsAt: new Date(Date.now() + 7200000).toISOString(),
                },
              ],
              extraUsage: null,
            },
          ],
        },
      }),
    );
  test.slow();
  await resetWithAgents();
  await page.setViewportSize({ width: 1400, height: 950 });
  await openChats(page);
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), PROJECT);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  const { id: projectId } = (await created.json()) as { id: string };
  parentId = randomUUID();
  pieces = planned({ id: projectId, name: PROJECT });
  if (mixed)
    Object.assign(pieces[1]!, { provider: 'codex', agentName: 'Codex', model: 'gpt-6-luna' });
  const action: StartThreadsAction = {
    ...(mixed ? { leadProvider: 'claude' as const } : {}),
    action: 'start_threads',
    parent: { id: parentId, title: PARENT },
    pieces,
  };
  await seedChats([
    {
      id: parentId,
      title: PARENT,
      projectIds: [projectId],
      run: { status: 'awaiting_approval', provider: 'claude', agentMode: 'default' },
      approval: {
        kind: 'spark_action',
        title: threadActionQuestion(action),
        payload: {
          sparkAction: action,
          sparkResult: { state: 'waiting', message: null, url: null },
          sparkRequested: true,
        },
        options: [
          {
            optionId: SPARK_ACTION_OPTION.confirm,
            name: mixed ? 'Allow once' : threadActionLabels.start_threads.confirm,
            kind: 'allow_once',
          },
          ...(mixed
            ? [
                {
                  optionId: REMEMBER_PROVIDERS,
                  name: 'Always allow',
                  kind: 'allow_always' as const,
                },
              ]
            : []),
          { optionId: SPARK_ACTION_OPTION.decline, name: 'Discard', kind: 'reject_once' },
        ],
      },
    },
  ]);
  await openChats(page);
  await page
    .getByRole('navigation', { name: 'Camps' })
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${PARENT}`) }))
    .click();
  await expect(card(page)).toBeVisible();
});

const card = (page: Page) =>
  page.getByRole('main').getByRole('group', { name: /^Start 4 threads\?/ });
const rows = (page: Page) =>
  card(page).getByRole('list', { name: 'Threads to start' }).locator('> li');

function decision(page: Page) {
  return page.waitForRequest(
    (request) => request.url().endsWith('/decision') && request.method() === 'POST',
  );
}

async function pick(page: Page, picker: string, choice: RegExp) {
  await card(page).getByRole('button', { name: picker }).click();
  await page
    .getByRole('menu', { name: picker })
    .getByRole('menuitemradio', { name: choice })
    .click();
}

test('the plan card lists each piece and Edit changes a piece’s model and effort before Start', async ({
  page,
}) => {
  await expect(rows(page).locator('b')).toHaveText(pieces.map((piece) => piece.title));
  await expect(rows(page).nth(0)).toContainText('storefront · New branch');
  await expect(rows(page).nth(0)).toContainText('Same as this chat');
  await expect(rows(page).nth(1)).toContainText('Claude · Sonnet 5 · medium effort');
  await expect(rows(page).nth(2)).toContainText('Stacked on 1');
  await expect(rows(page).nth(3)).toContainText('Starts after 1, 2, 3');
  await expect(card(page).getByRole('button')).toHaveText([
    'Show each task ›',
    'Start',
    'Edit',
    'Discard',
  ]);

  await expect(card(page).getByText('Move cart totals behind totals/.')).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Show each task ›' }).click();
  await expect(card(page).getByText('Move cart totals behind totals/.')).toBeVisible();

  const edit = card(page).getByRole('button', { name: 'Edit' });
  const fill = () => edit.evaluate((button) => getComputedStyle(button).backgroundColor);
  const discard = card(page).getByRole('button', { name: 'Discard' });
  await expect(edit).toHaveAttribute('aria-pressed', 'false');
  const resting = await fill();
  await edit.focus();
  await page.keyboard.press('Enter');
  await expect(edit).toHaveAttribute('aria-pressed', 'true');
  const look = () =>
    edit.evaluate(async (button) => {
      await Promise.allSettled(button.getAnimations().map((animation) => animation.finished));
      const { backgroundColor, boxShadow } = getComputedStyle(button);
      return { backgroundColor, boxShadow };
    });
  await discard.hover();
  await expect.poll(fill).not.toBe(resting);
  const pressed = await look();
  expect(pressed.boxShadow).toContain('inset');
  await edit.hover();
  await expect.poll(look).toEqual(pressed);
  await expect(
    card(page).getByRole('group', { name: 'Model and effort for E2E checkout tests' }),
  ).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(card(page).getByRole('button', { name: 'Start', exact: true })).toBeFocused();

  await pick(page, 'Model for E2E checkout tests', /^Sonnet 5/);
  await pick(page, 'Effort for E2E checkout tests', /^low/);
  await expect(card(page).getByRole('button', { name: 'Model for E2E checkout tests' })).toHaveText(
    'Sonnet 5',
  );
  for (const [theme, skin] of Object.entries(SKINS)) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const results = await new AxeBuilder({ page })
      .include('.appr.sac')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    if (SHOT && theme === 'dark') await page.screenshot({ path: SHOT });
  }

  await edit.click();
  await expect(rows(page).nth(3)).toContainText('Claude · Sonnet 5 · low effort');
  const sent = decision(page);
  await card(page).getByRole('button', { name: 'Start', exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({
    optionId: SPARK_ACTION_OPTION.confirm,
    edits: { threads: [{ id: pieces[3]!.conversationId, model: 'sonnet', effort: 'low' }] },
  });
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/conversations/${parentId}/threads`);
      const body = (await response.json()) as {
        threads: { title: string; startedWith: { model: string | null; effort: string | null } }[];
      };
      return body.threads.find((row) => row.title === 'E2E checkout tests')?.startedWith;
    })
    .toMatchObject({ model: 'sonnet', effort: 'low' });
});

test('Discard sends no edits and starts nothing', async ({ page }) => {
  await card(page).getByRole('button', { name: 'Edit' }).click();
  await pick(page, 'Model for Payments API v2', /^Sonnet 5/);
  const sent = decision(page);
  await card(page).getByRole('button', { name: 'Discard' }).click();
  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body.optionId).toBe(SPARK_ACTION_OPTION.decline);
  expect(body.edits).toBeUndefined();
  await expect(card(page).getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
  const response = await page.request.get(`/api/conversations/${parentId}/threads`);
  expect(((await response.json()) as { threads: unknown[] }).threads).toEqual([]);
});

test('Cross-provider approval shows the pair and reported usage at both widths', async ({
  page,
}) => {
  const plan = card(page);
  await expect(plan.getByText('Claude → Codex')).toBeVisible();
  await expect(plan.getByText(/5h · 42% used/)).toBeVisible();
  for (const width of [1400, 390]) {
    await page.setViewportSize({ width, height: 950 });
    await expect(plan.getByRole('button', { name: 'Always allow' })).toBeVisible();
    await expect(plan.getByRole('button', { name: 'Allow once' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(plan.getByRole('button', { name: 'Allow once' })).toBeInViewport({ ratio: 1 });
    expect(await plan.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
      1,
    );
    await expect(plan).toBeInViewport({ ratio: 1 });
    if (process.env.CONSENT_SHOTS)
      await plan.screenshot({
        path: path.join(process.env.CONSENT_SHOTS, 'consent-' + width + '.png'),
        animations: 'disabled',
      });
  }
});
