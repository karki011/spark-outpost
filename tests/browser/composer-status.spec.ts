import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { BUILD_REQUEST, chatRepo, projectChat, resetWithAgents, send } from './project-chat-kit.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { shoot } from './docs-seed.ts';
import { openChats } from './navigation.ts';
import { seedChats, type SeedApproval } from './sidebar-seed.ts';

const SHOTS = process.env.COMPOSER_STATUS_SHOTS ?? '';
const GREP = "git grep -l -i 'AI_USER' -- apps/web/src packages/contracts/src";
const LONG_MESSAGE = Array.from({ length: 50 }, (_, index) => `Line ${index + 1}.`).join('\n\n');

const grep: SeedApproval = { kind: 'execute', title: GREP, command: GREP };
const edit: SeedApproval = {
  kind: 'edit',
  title: 'Edit monitors-table.tsx',
  paths: ['/work/app/src/monitors/monitors-table.tsx'],
};
const plan: SeedApproval = {
  kind: 'other',
  title: 'Plan',
  plan: '# Add CSV export\n\n1. Write `src/export.ts`\n2. Add a button',
};

const line = (page: Page) => page.locator('.cstatus');
const shown = (page: Page) => line(page).locator('.cs-wrap');
const waiting = (page: Page) => line(page).getByRole('button', { name: /^Waiting for you/ });
const card = (page: Page, name: RegExp) => page.getByRole('group', { name });

async function shots(page: Page, name: string) {
  if (!SHOTS) return;
  await page.evaluate(() => document.documentElement.removeAttribute('data-skin'));
  await shoot(page, SHOTS, name, page.locator('.main'));
}

async function scrollAway(page: Page) {
  await page.locator('.thread').evaluate((element) => (element.scrollTop = 0));
}

async function openWaitingChat(page: Page, approvals: SeedApproval[]) {
  await seedChats([
    {
      title: 'Find the AI user',
      message: LONG_MESSAGE,
      run: { status: 'awaiting_approval' },
      approvals,
    },
  ]);
  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText('Find the AI user');
}

async function sql<T extends object>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = openTestDb();
  try {
    const { rows } = await db.query<T>(text, values);
    return rows;
  } finally {
    await db.end();
  }
}

async function emit(runId: string, event: Record<string, unknown>) {
  await sql(
    `INSERT INTO run_events (run_id, seq, type, payload)
     SELECT $1, coalesce(max(seq), 0) + 1, $2, $3 FROM run_events WHERE run_id = $1`,
    [runId, event.type, JSON.stringify(event)],
  );
}

const stepStarted = (stepName: string) => ({ type: 'STEP_STARTED', stepName });
const stepFinished = (stepName: string) => ({ type: 'STEP_FINISHED', stepName });

test.describe('waiting for you', () => {
  test.beforeEach(async () => {
    await resetTestDatabase({ onboarded: true });
  });

  test('one approval is one line that says what, and jumps to the card', async ({ page }) => {
    test.setTimeout(60_000);
    await openWaitingChat(page, [grep]);
    const approval = card(page, /^Run .+\?$/);
    await expect(approval).toBeInViewport();
    await expect(waiting(page)).toHaveCount(0);
    await scrollAway(page);
    await expect(approval).not.toBeInViewport();
    await expect(waiting(page)).toHaveText(
      /^Waiting for you · approve git grep -l -i 'AI_USER' …\s*Review$/,
    );
    await expect(waiting(page).locator('code')).toHaveText("git grep -l -i 'AI_USER' …");
    await expect(line(page).getByRole('status')).toHaveText(
      "Waiting for you: approve git grep -l -i 'AI_USER' …",
    );
    const lineBox = (await line(page).boundingBox())!;
    const composerBox = (await page.locator('.composer').boundingBox())!;
    expect(lineBox.y + lineBox.height).toBeLessThanOrEqual(composerBox.y + 1);
    expect(lineBox.height).toBeLessThan(44);

    await waiting(page).hover();
    await expect(page.getByRole('tooltip')).toContainText(GREP);
    const axe = await new AxeBuilder({ page }).include('.cstatus').analyze();
    expect(axe.violations).toEqual([]);
    await shots(page, 'waiting-approval');

    await expect(approval).not.toBeInViewport();
    await waiting(page).click();
    await expect(approval).toBeInViewport();
    await expect(approval.locator('.appr-h')).toBeFocused();
    await expect(waiting(page)).toHaveCount(0);

    await page.getByRole('textbox', { name: 'Message' }).focus();
    await scrollAway(page);
    await page.keyboard.press('ControlOrMeta+Shift+Y');
    await expect(approval.locator('.appr-h')).toBeFocused();
    await expect(approval).toBeInViewport();
  });

  test('a plan says there is a plan to review', async ({ page }) => {
    await openWaitingChat(page, [plan]);
    await expect(card(page, /Approve the plan\?/)).toBeInViewport();
    await scrollAway(page);
    await expect(waiting(page)).toContainText('Waiting for you · plan to review');
    await expect(card(page, /Approve the plan\?/)).toBeVisible();
    await shots(page, 'waiting-plan');
  });

  test('several waiting things collapse to a count with a short list', async ({ page }) => {
    await openWaitingChat(page, [grep, edit]);
    await expect(card(page, /^Edit .+\?$/)).toBeInViewport();
    await scrollAway(page);
    await expect(waiting(page)).toContainText('Waiting for you · 2 things');
    await expect(waiting(page)).toHaveAttribute('aria-expanded', 'false');
    await waiting(page).click();
    await expect(waiting(page)).toHaveAttribute('aria-expanded', 'true');
    const list = line(page).getByRole('list', { name: 'Waiting for you' });
    await expect(list.getByRole('button')).toHaveText([
      "approve git grep -l -i 'AI_USER' …",
      'approve edit monitors-table.tsx',
    ]);
    await shots(page, 'waiting-several');
    await list.getByRole('button', { name: 'approve edit monitors-table.tsx' }).click();
    const change = card(page, /^Edit .+\?$/);
    await expect(change.locator('.appr-h')).toBeFocused();
    await expect(list).toHaveCount(0);
  });

  test('with reduced motion the line holds still and still jumps', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWaitingChat(page, [grep]);
    const approval = card(page, /^Run .+\?$/);
    await expect(approval).toBeInViewport();
    await scrollAway(page);
    await expect(approval).not.toBeInViewport();
    await expect(waiting(page)).toBeVisible();
    const animation = await line(page)
      .locator('.cs-blob .mark-tile')
      .evaluate((element) => getComputedStyle(element).animationName);
    expect(animation).toBe('none');
    await waiting(page).click();
    await expect(approval).toBeInViewport();
    await expect(approval.locator('.appr-h')).toBeFocused();
  });
});

test('while the agent works out of view the band says what it is doing, and the line says Done only aloud', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await resetTestDatabase({ onboarded: true });
  const [chatId] = await seedChats([{ title: 'Tidy the monitors', run: { status: 'running' } }]);
  const [run] = await sql<{ id: string }>('SELECT id FROM runs WHERE conversation_id = $1', [
    chatId,
  ]);
  const runId = run!.id;
  await emit(runId, { type: 'RUN_STARTED', runId, threadId: chatId });
  await openChats(page);
  const band = page.getByRole('region', { name: 'Running in this chat' });
  const now = band.getByRole('button', { expanded: false });
  const turnHead = page.locator('.thread .turn-working');
  await expect(turnHead).toBeInViewport();
  await expect(band).toHaveCount(0);
  await page.addStyleTag({ content: '.thread .col { padding-bottom: 200vh; }' });
  await page.locator('.thread').evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(turnHead).not.toBeInViewport();
  await expect(now).toContainText('Turn');
  await expect(shown(page)).toHaveCount(0);

  await emit(runId, stepStarted(`\`${GREP}\``));
  await expect(now).toContainText("Turn · git grep -l -i 'AI_USER'");
  await emit(runId, stepFinished(`\`${GREP}\``));
  await emit(runId, stepStarted('`GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123 gh pr list`'));
  await expect(now).toContainText('gh pr list');
  await expect(band).not.toContainText('ghp_');
  await shots(page, 'running');

  await sql(
    `UPDATE runs SET status = 'succeeded', started_at = now() - interval '134 seconds',
       finished_at = now() WHERE id = $1`,
    [runId],
  );
  await emit(runId, { type: 'RUN_FINISHED', runId, threadId: chatId });
  await expect(line(page).getByRole('status')).toHaveText('Done after 2m 14s');
  await expect(band).toHaveCount(0);
  await expect(line(page).locator('.cs-line')).toHaveCount(0);
  await shots(page, 'done');
});

test('the band takes over the turn and its Stop only once the Working line is out of view', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await resetWithAgents();
  const repo = chatRepo();
  try {
    await page.setViewportSize({ width: 1400, height: 900 });
    await projectChat(page, repo, 'Auto-edit');
    await send(page, `${BUILD_REQUEST} #build #slowbuild`);
    const working = page.locator('.thread .turn-working').last();
    await expect(page.locator('.thread .msg.ai .mood').last()).toHaveText('working', {
      timeout: 30_000,
    });
    const band = page.getByRole('region', { name: 'Running in this chat' });
    await expect(working).toBeInViewport();
    await expect(working).toContainText('Esc to stop');
    await expect(band).toHaveCount(0);
    await shots(page, 'working-in-view');

    await page.addStyleTag({ content: '.thread .col { padding-bottom: 200vh; }' });
    const thread = page.locator('.thread');
    await thread.evaluate((element) => (element.scrollTop = element.scrollHeight));
    await expect(working).not.toBeInViewport();
    await expect(band).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Stop turn' })).toHaveCount(1);
    await shots(page, 'working-out-of-view');

    await band.getByRole('button', { name: 'Stop turn' }).click();
    await expect(page.locator('.thread .msg.ai .mood').last()).toHaveText('stopped', {
      timeout: 30_000,
    });
    await expect(band).toHaveCount(0);
  } finally {
    repo.remove();
  }
});
