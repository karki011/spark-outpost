import { expect, test, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { emitVoice, installFakeVoice, say, voiceCalls } from './fake-voice.ts';

async function finishAnswer(page: Page) {
  const spoken = async () =>
    (await voiceCalls(page)).filter((c) => c.op === 'speak').map((c) => c.args[0] as string);
  await expect.poll(async () => (await spoken()).length).toBe(1);
  if (!(await spoken())[0]?.includes('Who needs me')) {
    await emitVoice(page, { kind: 'spoken', id: 'spoken-1', interrupted: false });
    await expect.poll(async () => (await spoken()).length).toBe(2);
  }
  const lines = await spoken();
  expect(lines.join(' ')).toMatch(/^This reply .*real model\. You wrote: "Who needs me"$/);
  expect((await voiceCalls(page)).some((c) => c.op === 'follow')).toBe(false);
  await emitVoice(page, { kind: 'spoken', id: 'spoken-' + lines.length, interrupted: false });
  return lines.length;
}

test('Enter reads a spoken question’s answer once, without reading a typed repeat', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await say(page, 'Who needs me?');
  await expect(island).toHaveAttribute('data-view', 'peek');
  await expect(island.getByRole('textbox')).toHaveCount(0);
  await island.getByRole('button', { name: 'Show voice request' }).click();
  const ask = island.getByRole('textbox', { name: 'Ask Spark' });
  await expect(ask).toHaveValue('Who needs me');
  const replies = async () => (await voiceCalls(page)).filter((call) => call.op === 'speak');
  await ask.press('Enter');
  const chunks = await finishAnswer(page);
  await ask.fill('Who needs me');
  await ask.press('Enter');
  await expect(island.getByText('You wrote: "Who needs me"')).toHaveCount(2);
  expect(await replies()).toHaveLength(chunks);
});

test('clearing dictation and typing a new question keeps its answer silent', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await say(page, 'Who needs me?');
  await expect(island).toHaveAttribute('data-view', 'peek');
  await expect(island.getByRole('textbox')).toHaveCount(0);
  await island.getByRole('button', { name: 'Show voice request' }).click();
  const ask = island.getByRole('textbox', { name: 'Ask Spark' });
  await expect(ask).toHaveValue('Who needs me');
  await ask.clear();
  await island.getByRole('button', { name: 'Dictate' }).click();
  await expect(island.getByRole('button', { name: 'Stop dictating' })).toBeVisible();
  await emitVoice(page, {
    kind: 'final',
    id: 'listen-2',
    text: 'Check my tasks',
    reason: 'stopped',
  });
  await expect(ask).toHaveValue('Check my tasks');
  await ask.clear();
  await ask.fill('What is due today');
  await ask.press('Enter');
  await expect(island.getByText('You wrote: "What is due today"')).toBeVisible();
  expect((await voiceCalls(page)).filter((call) => call.op === 'speak')).toEqual([]);
});

test('wake drafts stay local and hands-free waits for playback before following up', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  const wake = { kind: 'wake', text: 'Who needs me?', handsFree: false };
  await emitVoice(page, wake);
  await expect(island).toHaveAttribute('data-view', 'peek');
  await expect(island.getByRole('textbox')).toHaveCount(0);
  await island.getByRole('button', { name: 'Show voice request' }).click();
  const ask = island.getByRole('textbox', { name: 'Ask Spark' });
  await expect(ask).toHaveValue('Who needs me');
  await ask.fill('My unfinished draft');
  await emitVoice(page, { ...wake, handsFree: true });
  await expect(island.getByText(/Kept your draft/)).toBeVisible();
  await expect(ask).toHaveValue('My unfinished draft');
  await island.getByRole('button', { name: 'Dictate' }).click();
  await expect(island.getByRole('button', { name: 'Stop dictating' })).toBeVisible();
  await emitVoice(page, { kind: 'final', id: 'listen-1', text: 'updated', reason: 'stopped' });
  await expect(ask).toHaveValue(/updated/);
  await expect(island.getByText(/Kept your draft/)).toHaveCount(0);
  await ask.clear();
  await expect(island.getByText(/Kept your draft/)).toHaveCount(0);
  await emitVoice(page, { ...wake, handsFree: true });
  const ops = async () => (await voiceCalls(page)).map((c) => c.op);
  await expect.poll(ops).toContain('speak');
  expect(await ops()).not.toContain('follow');
  await finishAnswer(page);
  await expect.poll(ops).toContain('follow');
  await expect(island.getByText('You wrote: "Who needs me"')).toHaveCount(1);
});

test('hands-free answers and follow-up stay on Scout without expanding', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await emitVoice(page, { kind: 'wake', text: 'Who needs me?', handsFree: true });
  const ops = async () => (await voiceCalls(page)).map((c) => c.op);
  await expect.poll(ops).toContain('speak');
  await expect(island).toHaveAttribute('data-view', 'peek');
  await expect(island.getByRole('textbox')).toHaveCount(0);
  const chunks = await finishAnswer(page);
  await expect.poll(ops).toContain('follow');
  await expect(island).not.toHaveAttribute('data-voice', 'request');
  await expect(island).toHaveAttribute('data-view', 'peek');
  expect((await ops()).filter((op) => op === 'speak')).toHaveLength(chunks);
});

test('Scout starts speaking before history arrives and a voice stop discards the rest', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  await expect(page.getByRole('region', { name: 'Spark Island' })).toBeVisible();
  await page.route('**/spark-assistant/history**', (route) =>
    route.fulfill({ json: { exchanges: [], topics: [], older: null } }),
  );
  await emitVoice(page, {
    kind: 'wake',
    text: 'Tell me about ' + 'natural science '.repeat(16),
    handsFree: true,
  });
  await expect
    .poll(async () => (await voiceCalls(page)).find((c) => c.op === 'speak')?.args[0])
    .toMatch(/real model\.$/);
  await emitVoice(page, { kind: 'wakeStop' });
  await emitVoice(page, { kind: 'spoken', id: 'spoken-1', interrupted: false });
  const db = openTestDb();
  try {
    await expect
      .poll(async () => (await db.query('SELECT status FROM runs')).rows[0]?.status)
      .toBe('succeeded');
  } finally {
    await db.end();
  }
  const calls = await voiceCalls(page);
  expect(calls.some((c) => c.op === 'hush')).toBe(true);
  expect(calls.filter((c) => c.op === 'speak')).toHaveLength(1);
  expect(calls.some((c) => c.op === 'follow')).toBe(false);
});

test('hands-free follows without speaking when Speak answers is disabled', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: false });
  await page.goto('/island');
  await expect(page.getByRole('region', { name: 'Spark Island' })).toBeVisible();
  await emitVoice(page, { kind: 'wake', text: 'Who needs me?', handsFree: true });
  const ops = async () => (await voiceCalls(page)).map((c) => c.op);
  await expect.poll(ops).toContain('follow');
  expect(await ops()).not.toContain('speak');
});

test('unaddressed conversation turns stay in Ask and never start Pilot', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: false });
  await page.goto('/island');
  await expect(page.getByRole('region', { name: 'Spark Island' })).toBeVisible();
  for (const [index, text] of ['Pilot mode, open Finder', 'What is the volume?'].entries()) {
    await emitVoice(page, { kind: 'wake', text, handsFree: true, conversation: true });
    await expect
      .poll(async () => (await voiceCalls(page)).filter((c) => c.op === 'follow').length)
      .toBe(index + 1);
    await expect(page.getByRole('button', { name: 'Start Pilot' })).toHaveCount(0);
  }
  expect((await voiceCalls(page)).some((c) => c.op === 'pilotSearch')).toBe(false);
});

test('opening a hands-free answer shows the result alone and keeps history one click away', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: false });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await emitVoice(page, { kind: 'wake', handsFree: true, text: 'Who needs me?' });
  await expect.poll(async () => (await voiceCalls(page)).some((c) => c.op === 'follow')).toBe(true);
  await island.getByRole('button', { name: 'Show voice request' }).click();
  await expect(island.getByText('You wrote: "Who needs me"')).toBeVisible();
  await expect(island.getByRole('textbox')).toHaveCount(0);
  await expect(island.locator('.isl-ask-q, .isl-khint')).toHaveCount(0);
  await expect(island.getByRole('button', { name: 'Assistant history' })).toBeVisible();
  await island.getByRole('button', { name: 'Ask Spark', exact: true }).click();
  await expect(island.getByRole('textbox', { name: 'Ask Spark' })).toBeVisible();
});

test('Scout pulses while listening and keeps a steady ring with reduced motion', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { wakeWord: true, accessibility: true });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/island');
  const scout = page.locator('.isl-scout-wrap');
  await expect(scout).toBeVisible();
  const ring = () => scout.evaluate((el) => getComputedStyle(el, '::after').animationName);
  await emitVoice(page, { kind: 'glow', active: true });
  await expect.poll(ring).toBe('scout-wake-pulse');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(ring).toBe('none');
  await expect
    .poll(() => scout.evaluate((el) => getComputedStyle(el, '::after').borderTopWidth))
    .toBe('2px');
  await emitVoice(page, { kind: 'glow', active: false });
  await expect
    .poll(() => scout.evaluate((el) => getComputedStyle(el, '::after').content))
    .toBe('none');
});
