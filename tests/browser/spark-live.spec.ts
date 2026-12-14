import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type {
  SparkUsage,
  TeammateList,
  TeammateView,
  TeammateWork,
} from '../../packages/contracts/src/index.ts';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';

const RUN_A = '00000000-0000-4000-8000-00000000a001';
const RUN_B = '00000000-0000-4000-8000-00000000a002';
const OTHER_CHAT = '00000000-0000-4000-8000-00000000c002';
const ROW_A = '00000000-0000-4000-8000-00000000d001';
const ROW_B = '00000000-0000-4000-8000-00000000d002';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

const main = (page: Page) => page.locator('main.sparks');
const card = (page: Page, name: string) =>
  main(page).getByRole('button', { name: new RegExp(`^Open ${name}\\.`) });

async function homeChat(page: Page, sparkId: string): Promise<string> {
  const response = await page.request.post(`/api/teammates/${sparkId}/home`, { data: {} });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { conversationId: string }).conversationId;
}

async function showBusy(page: Page, sparkId: string, live: Partial<TeammateView>) {
  await page.route('**/api/teammates', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as TeammateList;
    const teammates = list.teammates.map((spark) =>
      spark.id === sparkId ? { ...spark, ...live } : spark,
    );
    await route.fulfill({ response, json: { ...list, teammates } });
  });
}

async function showHistory(page: Page, sparkId: string, recent: SparkUsage['recent']) {
  await page.route(`**/api/teammates/${sparkId}/usage`, async (route) => {
    const response = await route.fetch();
    const usage = (await response.json()) as SparkUsage;
    await route.fulfill({ response, json: { ...usage, recent } });
  });
}

async function tallEnough(locator: Locator, min: number) {
  const box = await locator.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(min);
}

async function smallestText(scope: Locator): Promise<number> {
  return scope.evaluate((root) => {
    const sizes = [...root.querySelectorAll<HTMLElement>('*')]
      .filter((element) =>
        [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        ),
      )
      .map((element) => parseFloat(getComputedStyle(element).fontSize));
    return Math.min(...sizes);
  });
}

test('a Spark’s page shows its state, where it works and who asked, by keyboard and by name', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const pip = await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  await addSpark(page, { name: 'Wren', role: 'Docs writer' });
  const chat = await homeChat(page, pip);
  const workingIn: TeammateWork[] = [
    {
      runId: RUN_A,
      conversationId: chat,
      conversationTitle: 'Fix the crash',
      projectName: 'spark-outpost',
      workflowName: null,
      kind: 'chat',
    },
    {
      runId: RUN_B,
      conversationId: OTHER_CHAT,
      conversationTitle: 'Morning check',
      projectName: null,
      workflowName: 'Morning check',
      kind: 'check',
    },
  ];
  await showBusy(page, pip, { state: 'needs_you', needsYou: 1, running: 2, workingIn });
  await showHistory(page, pip, [
    {
      id: ROW_A,
      kind: 'job',
      conversationId: chat,
      title: 'Review parseDate',
      workflowName: null,
      status: 'succeeded',
      at: new Date().toISOString(),
      tokens: 1200,
      costUsd: null,
      requestedBy: 'agent',
      provider: 'claude',
      model: 'sonnet',
    },
    {
      id: ROW_B,
      kind: 'step',
      conversationId: null,
      title: 'Morning check',
      workflowName: 'Morning check',
      status: 'succeeded',
      at: new Date().toISOString(),
      tokens: 0,
      costUsd: null,
      requestedBy: 'schedule',
      provider: 'codex',
      model: null,
    },
  ]);

  await openSparksPage(page);
  await expect(card(page, 'Pip')).toHaveAccessibleName(/Needs you · 2 running\.$/);
  await expect(card(page, 'Wren')).not.toHaveAccessibleName(/running|Idle/);

  await card(page, 'Pip').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Pip' })).toBeVisible();
  await expect(main(page).locator('.spk-state-pill')).toHaveText('Needs you · 2 running');
  await expect(main(page).locator('.spk-state-pill svg')).toHaveCount(1);
  const who = page.getByRole('complementary', { name: 'Pip' });
  await expect(who.locator('.spk-say')).toHaveText('I’m waiting for you.');
  await expect(who.locator('.tm-face')).toHaveAttribute('data-look', 'needs_you');
  await expect(who.locator('.tm-face')).toHaveAttribute('aria-hidden', 'true');
  await expect(main(page).getByRole('tab')).toHaveCount(0);
  await expect(main(page).locator('.btn.primary')).toHaveText(['Talk to Pip']);
  await tallEnough(who.getByRole('button', { name: 'Talk to Pip' }), 28);
  await tallEnough(page.getByRole('button', { name: 'More for Pip' }), 28);

  const working = page.getByRole('region', { name: 'Working in' });
  await expect(working).toContainText('2 running');
  await expect(working).toContainText('1 item is waiting for you');
  const places = working.getByRole('list', { name: 'Where Pip is working' }).getByRole('listitem');
  await expect(places).toHaveCount(2);
  await expect(places.nth(0)).toContainText('Chat · spark-outpost');
  await expect(places.nth(1)).toContainText('Scheduled check: Morning check · No camp');

  const recent = page.getByRole('region', { name: 'Recent activity' });
  await expect(recent).toContainText('Asked by a chat’s agent · Claude · Sonnet 5');
  await expect(recent).toContainText('Asked by a schedule · Codex · Default model');

  await animationsSettled(page);
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('main.sparks')
    .analyze();
  expect(scan.violations).toEqual([]);
  expect(await smallestText(main(page))).toBeGreaterThanOrEqual(12);
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === 'running' &&
            (animation.effect as KeyframeEffect | null)?.target?.closest('main.sparks'),
        ).length,
  );
  expect(moving).toBe(0);

  const open = working.getByRole('button', { name: 'Open the chat Fix the crash' });
  await tallEnough(open, 28);

  await page.getByRole('button', { name: 'All Sparks' }).focus();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Pip')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(working).toContainText('2 running');

  await working.getByRole('button', { name: 'Open the chat Fix the crash' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
});

test('a live change updates the open Spark’s page without moving focus or losing typed text', async ({
  page,
}) => {
  const pip = await addSpark(page, { name: 'Pip', role: 'Code reviewer' });
  const live: Partial<TeammateView> = {};
  await showBusy(page, pip, live);
  await openSparksPage(page);
  await card(page, 'Pip').click();
  await expect(main(page).locator('.spk-state-pill')).toHaveText('Idle');

  const setup = await openSparkEditor(page, 'Pip', 'Setup');
  const name = setup.getByRole('textbox', { name: 'Name' });
  await name.fill('Pip the second');
  await name.evaluate((input: HTMLInputElement) => {
    input.dataset.mounted = 'before';
    input.setSelectionRange(3, 3);
  });

  Object.assign(live, {
    state: 'working',
    running: 1,
    workingIn: [
      {
        runId: RUN_A,
        conversationId: OTHER_CHAT,
        conversationTitle: 'Fix the crash',
        projectName: null,
        workflowName: null,
        kind: 'chat',
      },
    ],
  });
  await page.request.patch(`/api/teammates/${pip}`, { data: { role: 'Reviewer' } });

  await expect(main(page).locator('.spk-state-pill')).toHaveText('Working');
  await expect(main(page).getByRole('status').filter({ hasText: 'Pip' })).toHaveText(
    'Pip: Working',
  );
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Pip the second');
  await expect(name).toHaveAttribute('data-mounted', 'before');
  expect(await name.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(3);

  await page.getByRole('button', { name: 'Back to Pip' }).click();
  await expect(page.getByRole('complementary', { name: 'Pip' }).locator('.spk-say')).toHaveText(
    'I’m working in Fix the crash.',
  );
  await expect(page.getByRole('button', { name: 'More for Pip' })).toBeFocused();
});
