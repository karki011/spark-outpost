import { expect, test, type Page } from '@playwright/test';
import type { DesktopSpeech } from '../../apps/web/src/voice/speech-bridge.ts';
import type { ScreenAction } from '../../packages/contracts/src/voice.ts';
import { resetTestDatabase, openTestDb } from './database.ts';
import { emitVoice, installFakeVoice, voiceCalls, type VoiceCall } from './fake-voice.ts';

const wake = (page: Page, text: string) =>
  emitVoice(page, { kind: 'wake', text, handsFree: false });
const actions = async (page: Page) =>
  (await voiceCalls(page))
    .filter((call) => call.op === 'screen')
    .map((call) => call.args[0] as ScreenAction);

async function openGuide(page: Page) {
  await resetTestDatabase({ onboarded: true });
  const db = openTestDb();
  try {
    await db.query('UPDATE profiles SET mac_control=true');
  } finally {
    await db.end();
  }
  await installFakeVoice(page, { wakeWord: true, screenAware: true, accessibility: true });
  const setup = page.waitForResponse((r) => r.url().endsWith('/api/setup') && r.ok());
  await page.goto('/island');
  await setup;
  await expect(page.getByRole('region', { name: 'Spark Island' })).toBeVisible();
  await page.evaluate(() => {
    const win = window as unknown as {
      sparkDesktop: { speech: DesktopSpeech };
      voiceCalls: VoiceCall[];
    };
    win.sparkDesktop.speech.screen = async (action) => {
      win.voiceCalls.push({ op: 'screen', args: [action] });
      if (action.op === 'front') return { name: 'Preview' };
      if (action.op === 'guide') return { pointed: true, target: 'Zoom In' };
      if (action.op === 'press') return { pressed: true };
      return {};
    };
  });
  await wake(page, 'Guide me through Zoom In then Zoom Out.');
  const guide = page.getByRole('region', { name: 'Guide me' });
  await expect(guide.getByRole('status')).toContainText('Highlighted');
  return guide;
}

test('guide changes styles, renders pencil marks and follows only the current target', async ({
  page,
}) => {
  const guide = await openGuide(page);
  const button = (name: string) => guide.getByRole('button', { name, exact: true });
  const id = (await actions(page)).find((a) => a.op === 'guide')!.id;
  for (const style of ['Circle', 'Arrow', 'Spotlight']) {
    await button(style).click();
    await expect(button(style)).toHaveAttribute('aria-pressed', 'true');
  }
  await button('Pencil').click();
  const pad = guide.getByRole('img', { name: 'Pencil pad' });
  await expect(pad).toBeVisible();
  await pad.hover();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 60, { steps: 10 });
  await page.mouse.move(box.x + 140, box.y + 12, { steps: 10 });
  await page.mouse.up();
  await button('Draw').click();
  await expect(button('Pencil')).toHaveAttribute('aria-pressed', 'true');
  const last = (await actions(page)).at(-1)!;
  expect(last).toMatchObject({ id, op: 'guide', style: 'pencil' });
  expect(last.strokes?.[0]?.length).toBeGreaterThan(2);
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (
            node instanceof Element &&
            (node.matches('.isl-ask-head') || node.querySelector('.isl-ask-head'))
          )
            document.body.dataset.askFlashed = 'true';
    });
    observer.observe(document.body, { subtree: true, childList: true });
  });
  await emitVoice(page, { kind: 'guideChanged', id });
  await expect(guide).toContainText('Step 2 of 2');
  await expect(guide.getByRole('status')).toContainText('Highlighted');
  await emitVoice(page, { kind: 'guideChanged', id });
  await button('Back').click();
  await expect(guide).toContainText('Step 1 of 2');
  await button('Next').click();
  await expect(guide).toContainText('Step 2 of 2');
  expect(await page.evaluate(() => document.body.dataset.askFlashed)).toBeUndefined();
  await button('Stop').click();
  await expect(guide).toHaveCount(0);
  expect((await actions(page)).every((a) => ['guide', 'front', 'cancel'].includes(a.op))).toBe(
    true,
  );
});

test('asking Scout to take over still requires a local click', async ({ page }) => {
  const guide = await openGuide(page);
  await wake(page, 'Do it for me.');
  const press = guide.getByRole('button', { name: 'Press “Zoom In” in Preview' });
  await expect(press).toBeVisible();
  expect((await actions(page)).filter((a) => a.op === 'press')).toHaveLength(0);
  await press.click();
  await expect(guide.getByRole('status')).toContainText('Press sent');
  expect((await actions(page)).filter((a) => a.op === 'press')).toHaveLength(1);
});

test('spoken cancel closes a pending Pilot search without starting Ask Spark', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page);
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/spark-assistant')) posts.push(r.url());
  });
  await page.goto('/island');
  await expect(page.getByRole('region', { name: 'Spark Island' })).toBeVisible();
  await wake(page, 'Pilot mode, open Safari and search YouTube for ocean waves.');
  await page.getByRole('button', { name: 'Show Pilot request' }).click();
  const dismiss = page.getByRole('button', { name: 'Dismiss', exact: true });
  await expect(dismiss).toBeVisible();
  await emitVoice(page, { kind: 'press' });
  await expect
    .poll(async () => (await voiceCalls(page)).some((c) => c.op === 'resolved'))
    .toBe(true);
  await emitVoice(page, { kind: 'final', text: 'Cancel.', id: 'listen-1', reason: 'stopped' });
  await expect(dismiss).toHaveCount(0);
  await expect
    .poll(async () => (await voiceCalls(page)).filter((c) => c.op === 'dismissSearch').length)
    .toBe(1);
  expect(posts).toEqual([]);
});
