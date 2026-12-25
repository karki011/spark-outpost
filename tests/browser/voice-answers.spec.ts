import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { emitVoice, installFakeVoice, say, voiceCalls } from './fake-voice.ts';

test('Enter reads a spoken question’s answer once, without reading a typed repeat', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await say(page, 'Who needs me?');
  const ask = island.getByRole('textbox', { name: 'Ask Spark' });
  await expect(ask).toHaveValue('Who needs me');
  const replies = async () => (await voiceCalls(page)).filter((call) => call.op === 'speak');
  await ask.press('Enter');
  await expect.poll(async () => (await replies())[0]?.args[0]).toContain('Who needs me');
  await ask.fill('Who needs me');
  await ask.press('Enter');
  await expect(island.getByText('You wrote: "Who needs me"')).toHaveCount(2);
  expect(await replies()).toHaveLength(1);
});

test('clearing dictation and typing a new question keeps its answer silent', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await say(page, 'Who needs me?');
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
  const ask = island.getByRole('textbox', { name: 'Ask Spark' });
  await expect(ask).toHaveValue('Who needs me');
  await ask.fill('My unfinished draft');
  await emitVoice(page, { ...wake, handsFree: true });
  await expect(island.getByText(/Kept your draft/)).toBeVisible();
  await expect(ask).toHaveValue('My unfinished draft');
  await ask.clear();
  await expect(island.getByText(/Kept your draft/)).toHaveCount(0);
  await emitVoice(page, { ...wake, handsFree: true });
  const ops = async () => (await voiceCalls(page)).map((c) => c.op);
  await expect.poll(ops).toContain('speak');
  expect(await ops()).not.toContain('follow');
  await emitVoice(page, { kind: 'spoken', id: 'spoken-1', interrupted: false });
  await expect.poll(ops).toContain('follow');
  await expect(island.getByText('You wrote: "Who needs me"')).toHaveCount(1);
});
