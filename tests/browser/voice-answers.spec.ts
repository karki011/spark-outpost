import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { installFakeVoice, say, voiceCalls } from './fake-voice.ts';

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
