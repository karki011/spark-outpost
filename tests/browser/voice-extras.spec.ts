import { expect, test, type Page } from '@playwright/test';
import type { DesktopSpeech } from '../../apps/web/src/voice/speech-bridge.ts';
import { resetTestDatabase } from './database.ts';
import { installFakeVoice, voiceCalls } from './fake-voice.ts';
import { clickSettings } from './command-menu.ts';

async function openVoice(page: Page, name?: string) {
  await resetTestDatabase({ onboarded: true });
  if (name)
    expect((await page.request.put('/api/spark-assistant/identity', { data: { name } })).ok()).toBe(
      true,
    );
  await installFakeVoice(page);
  await page.goto('/');
  await page.evaluate(() => {
    const win = window as unknown as {
      sparkDesktop: { speech: DesktopSpeech };
      voiceCalls: { op: string; args: unknown[] }[];
    };
    const speech = win.sparkDesktop.speech;
    const get = speech.status;
    const update = speech.update;
    let speakerEnrolled = false;
    const settings = { wakeWord: true, verifySpeaker: false };
    speech.status = async () => {
      const status = await get();
      return (
        status && { ...status, speakerEnrolled, settings: { ...status.settings, ...settings } }
      );
    };
    speech.enroll = async (step) => {
      win.voiceCalls.push({ op: 'enroll', args: [step] });
      if (step === 2 || step === 'forget') {
        speakerEnrolled = step === 2;
        settings.verifySpeaker = speakerEnrolled;
      }
      return true;
    };
    speech.update = async (patch) => {
      Object.assign(settings, patch);
      await update(settings);
      return speech.status();
    };
    speech.vision = async (action) => {
      win.voiceCalls.push({ op: 'vision', args: [action] });
      return action === 'download' ? 'ready' : 'missing';
    };
    speech.screen = async () => ({ error: 'unavailable' });
  });
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Assistant' }).click();
  return page.getByRole('dialog', { name: 'Assistant' });
}

test('the assistant name is an optional second wake phrase', async ({ page }) => {
  const voice = await openVoice(page, 'Nova');
  const toggle = voice.getByRole('switch', { name: 'Use assistant name' });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(/Hey Nova/);
  await page.locator('summary').filter({ hasText: 'Edit' }).click();
  const name = page.getByRole('textbox', { name: 'Assistant name' });
  await name.fill('Luna');
  await name.press('Enter');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const win = window as unknown as { sparkDesktop: { speech: DesktopSpeech } };
        return (await win.sparkDesktop.speech.status())?.settings.wakeName;
      }),
    )
    .toBe('Luna');
  await expect(toggle).toHaveAccessibleDescription(/Hey Luna/);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
});

test('a failed wake sync does not undo a saved name', async ({ page }) => {
  await openVoice(page, 'Nova');
  await page.getByRole('switch', { name: 'Use assistant name' }).click();
  await page.locator('summary').filter({ hasText: 'Edit' }).click();
  await page.evaluate(() => {
    const win = window as unknown as { sparkDesktop: { speech: DesktopSpeech } };
    win.sparkDesktop.speech.update = async () => {
      throw new Error('offline');
    };
  });
  const name = page.getByRole('textbox', { name: 'Assistant name' });
  await name.fill('Luna');
  await name.press('Enter');
  await expect(
    page.getByText('Name saved. Check the wake phrase in Voice settings.'),
  ).toBeVisible();
  await expect(name).toHaveValue('Luna');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
});

test('no wake warning when voice is unavailable', async ({ page }) => {
  await openVoice(page, 'Nova');
  await page.locator('summary').filter({ hasText: 'Edit' }).click();
  await page.evaluate(() => {
    const win = window as unknown as { sparkDesktop: { speech: DesktopSpeech } };
    win.sparkDesktop.speech.status = async () => null;
  });
  const name = page.getByRole('textbox', { name: 'Assistant name' });
  await name.fill('Luna');
  await name.press('Enter');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await expect(name).toHaveValue('Luna');
  await expect(page.getByText(/Check the wake phrase/)).toHaveCount(0);
});

test('Voice ID requires three deliberate recordings, supports cancellation and can be forgotten with wake disabled', async ({
  page,
}) => {
  const voice = await openVoice(page);
  const setup = voice.getByRole('button', { name: 'Set up Voice ID' });
  const record = voice.getByRole('button', { name: 'Record phrase' });
  await setup.click();
  await record.click();
  await voice.getByRole('button', { name: 'Cancel', exact: true }).click();
  await setup.click();
  for (let i = 1; i <= 3; i++) {
    await expect(voice.getByText('Phrase ' + i + ' of 3')).toBeVisible();
    await record.click();
  }
  const verify = voice.getByRole('switch', { name: 'Voice ID' });
  await expect(verify).toBeChecked();
  await verify.click();
  await expect(verify).not.toBeChecked();
  await expect(voice.getByText(/Off. Your profile is saved/)).toBeVisible();
  await expect(setup).toHaveCount(0);
  await verify.click();
  await expect(verify).toBeChecked();
  await expect(voice.getByRole('switch', { name: 'Ask during meetings' })).toBeDisabled();
  await voice.getByRole('switch', { name: 'Listen for Spark' }).click();
  await expect(verify).toBeDisabled();
  await voice.getByRole('button', { name: 'Forget voice' }).click();
  await expect(verify).toHaveCount(0);
  expect((await voiceCalls(page)).filter((c) => c.op === 'enroll').map((c) => c.args[0])).toEqual([
    'prepare',
    0,
    'cancel',
    'prepare',
    0,
    1,
    2,
    'forget',
  ]);
});

test('Local vision needs separate download and enable actions', async ({ page }) => {
  const voice = await openVoice(page);
  const screen = voice.getByRole('switch', { name: 'Screen awareness' });
  const vision = voice.getByRole('switch', { name: 'Local vision' });
  await expect(vision).toHaveCount(0);
  await screen.click();
  await expect(vision).toBeDisabled();
  const download = voice.getByRole('button', { name: /Download Qwen3/ });
  await expect(download).toBeVisible();
  expect((await voiceCalls(page)).every((c) => c.op !== 'vision' || c.args[0] === 'status')).toBe(
    true,
  );
  await download.click();
  await expect(vision).toBeEnabled();
  await expect(vision).not.toBeChecked();
  await vision.click();
  await expect(vision).toBeChecked();
  await screen.click();
  await expect(vision).toHaveCount(0);
});

test('longer follow-ups require hands-free questions and start off', async ({ page }) => {
  const voice = await openVoice(page);
  const longer = voice.getByRole('switch', { name: 'Longer follow-ups' });
  await expect(longer).toHaveCount(0);
  await voice.getByRole('switch', { name: 'Hands-free questions' }).click();
  await expect(longer).not.toBeChecked();
  await longer.click();
  await expect(longer).toBeChecked();
});
