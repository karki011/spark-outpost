import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { shoot } from './docs-seed.ts';
import { openChats } from './navigation.ts';
import { seedPrFollowUp } from './pr-follow-up-seed.ts';

const WORKFLOW_RUN = randomUUID();
const SHOTS = process.env.NOW_BAND_SHOTS ?? '';

const band = (page: Page) => page.getByRole('region', { name: 'Running in this chat' });
const rows = (page: Page) => band(page).getByRole('list', { name: 'Running now' });

async function shots(page: Page, name: string) {
  if (SHOTS) await shoot(page, SHOTS, name, page.locator('.main'));
}

async function sql(text: string, values: unknown[] = []) {
  const db = openTestDb();
  try {
    return (await db.query<{ id: string }>(text, values)).rows;
  } finally {
    await db.end();
  }
}

async function seedRunningRound(): Promise<string> {
  const seeded = await seedPrFollowUp();
  await sql(
    `UPDATE runs SET status = 'running', finished_at = NULL
     WHERE conversation_id = $1 AND source = 'pr_follow_up'`,
    [seeded.conversationId],
  );
  await sql(
    `UPDATE pr_watches SET phase = 'fixing', approval_id = NULL WHERE conversation_id = $1`,
    [seeded.conversationId],
  );
  await sql('DELETE FROM approvals WHERE id = $1', [seeded.approvalId]);
  return seeded.conversationId;
}

async function addRun(conversationId: string, source: string, route: object | null, after = 1) {
  const id = randomUUID();
  const messageId = randomUUID();
  await sql(
    `INSERT INTO messages (id, conversation_id, role, content, created_at)
     VALUES ($1, $2, 'user', $3, now() + make_interval(secs => $4))`,
    [
      messageId,
      conversationId,
      source === 'ui' ? 'Tidy the parser tests' : 'Run Review flow',
      after,
    ],
  );
  await sql(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, source, route,
       started_at, created_at)
     VALUES ($1, $2, $3, 'fake', 'running', $4, $5, now(), now() + make_interval(secs => $6))`,
    [id, conversationId, messageId, source, route === null ? null : JSON.stringify(route), after],
  );
  return id;
}

async function stubWorkflow(page: Page, conversationId: string, laneRunId: string) {
  const stops: string[] = [];
  const run = {
    id: WORKFLOW_RUN,
    workflowId: 'review-flow',
    workflowName: 'Review flow',
    kind: 'run',
    source: 'manual',
    status: 'running',
    conversationId,
    pull: null,
    runId: laneRunId,
    stoppedBy: null,
    steps: ['look', 'report'].map((stepId, index) => ({
      stepId,
      sparkId: '00000000-0000-4000-8000-0000000000a1',
      dependsOn: index === 0 ? [] : ['look'],
      state: index === 0 ? 'running' : 'waiting',
      runId: null,
      note: null,
      startedAt: null,
      finishedAt: null,
    })),
    spend: { tokens: 0, costUsd: null, costSource: null },
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  await page.route(`**/api/workflow-runs/of-turn/${laneRunId}`, (route) =>
    route.fulfill({ json: run }),
  );
  await page.route(`**/api/workflow-runs/${WORKFLOW_RUN}/stop`, (route) => {
    stops.push(WORKFLOW_RUN);
    return route.fulfill({ json: { ...run, status: 'cancelled' } });
  });
  return stops;
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

test('a PR round with no turn shows in the band with its own Stop', async ({ page }) => {
  await seedRunningRound();
  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText('Fix the cents parser');
  const toggle = band(page).getByRole('button', { expanded: false });
  await expect(toggle).toContainText('PR #7 · round 1');
  await expect(band(page).getByRole('button', { name: 'Stop round' })).toBeVisible();
  await expect(band(page).getByRole('button', { name: 'Stop turn' })).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('.nowband').analyze();
  expect(axe.violations).toEqual([]);
});

test('a workflow run outside the turn shows in the band and Stop workflow stops it', async ({
  page,
}) => {
  const conversationId = await seedRunningRound();
  await sql(
    `UPDATE runs SET status = 'succeeded', finished_at = now() WHERE conversation_id = $1`,
    [conversationId],
  );
  const lane = await addRun(conversationId, 'workflow', { workflowLane: true });
  const stops = await stubWorkflow(page, conversationId, lane);
  await openChats(page);
  const toggle = band(page).getByRole('button', { expanded: false });
  await expect(toggle).toContainText('Review flow · step 1 of 2');
  await expect(page.getByRole('region', { name: 'Workflow runs' })).toHaveCount(0);
  await band(page).getByRole('button', { name: 'Stop workflow' }).click();
  await expect.poll(() => stops.length).toBe(1);
});

async function scrollAway(page: Page) {
  await page.addStyleTag({ content: '.thread .col { padding-bottom: 200vh; }' });
  await page.locator('.thread').evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(page.locator('.thread .turn-working').last()).not.toBeInViewport();
}

test('with a turn, a round and a workflow at once, each Stop names its target', async ({
  page,
}) => {
  const conversationId = await seedRunningRound();
  const lane = await addRun(conversationId, 'workflow', { workflowLane: true });
  await stubWorkflow(page, conversationId, lane);
  await addRun(conversationId, 'ui', null, 2);
  await page.setViewportSize({ width: 1400, height: 900 });
  await openChats(page);
  await expect(page.locator('.thread .turn-working').last()).toBeInViewport();
  await expect(band(page).getByRole('button', { expanded: false })).toHaveAccessibleName(
    'PR #7 · round 1 · Thinking , 2 running',
  );
  await expect(band(page).getByRole('button', { name: 'Stop turn' })).toHaveCount(0);

  await scrollAway(page);
  const toggle = band(page).getByRole('button', { expanded: false });
  await expect(toggle).toContainText('PR #7 · round 1');
  await expect(toggle).toContainText('3');
  await expect(band(page)).toBeInViewport();
  const bandBox = (await band(page).boundingBox())!;
  const composerBox = (await page.locator('.composer').boundingBox())!;
  expect(bandBox.y + bandBox.height).toBeLessThanOrEqual(composerBox.y + 1);
  expect(Math.abs(bandBox.x - composerBox.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(bandBox.width - composerBox.width)).toBeLessThanOrEqual(2);

  const quick = band(page).getByRole('button', { name: 'Stop turn' });
  await expect(quick).toHaveAttribute('aria-keyshortcuts', 'Escape');
  await expect(quick.locator('kbd')).toHaveText('Esc');

  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(rows(page).getByRole('button')).toHaveText([
    'Stop turnEsc',
    'Stop round',
    'Open run view',
    'Stop workflow',
  ]);
  await page.keyboard.press('Tab');
  await expect(rows(page).getByRole('button', { name: 'Stop turn' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(rows(page).getByRole('button', { name: 'Stop round' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(0);
  await expect(band(page).getByRole('button', { expanded: false })).toBeFocused();
  await expect(band(page).getByRole('button', { name: 'Stop turn' })).toBeVisible();
  await expect(band(page).getByRole('button', { name: 'Stop round' })).toHaveCount(0);
  await shots(page, 'band-collapsed');
  const axe = await new AxeBuilder({ page }).include('.nowband').analyze();
  expect(axe.violations).toEqual([]);
});

test('the band fits a narrow pane without scrolling sideways', async ({ page }) => {
  const conversationId = await seedRunningRound();
  const lane = await addRun(conversationId, 'workflow', { workflowLane: true });
  await stubWorkflow(page, conversationId, lane);
  await addRun(conversationId, 'ui', null, 2);
  await page.setViewportSize({ width: 360, height: 800 });
  await openChats(page);
  await scrollAway(page);
  const toggle = band(page).getByRole('button', { expanded: false });
  await expect(toggle).toContainText('PR #7 · round 1');
  await toggle.click();
  await expect(rows(page).getByRole('button')).toHaveCount(4);
  await shots(page, 'band-open-narrow');
  const fits = await page.evaluate(() => {
    const wide = (element: Element | null) =>
      element ? element.scrollWidth - element.clientWidth : 0;
    return {
      page: wide(document.scrollingElement),
      band: wide(document.querySelector('.nowband')),
      wrap: wide(document.querySelector('.nowband-wrap')),
    };
  });
  expect(fits).toEqual({ page: 0, band: 0, wrap: 0 });
  for (const button of await rows(page).getByRole('button').all()) {
    const box = (await button.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeGreaterThanOrEqual(28);
  }
});
