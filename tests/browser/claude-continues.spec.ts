import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openChats } from './navigation.ts';
import { resetWithAgents } from './project-chat-kit.ts';

const SHOTS = process.env.SPARK_REVIEW_SHOTS ?? '';

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const queued = (page: Page) =>
  page.getByRole('list', { name: 'Queued messages' }).getByRole('listitem');
const reply = (page: Page) => page.locator('.msg.ai').last();

test.beforeEach(async ({ page }) => {
  await resetWithAgents();
  await page.setViewportSize({ width: 1400, height: 900 });
});

async function startWithBackgroundTasks(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await composer(page).fill('Run the checks #build #ownfollowup #withtasks');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await composer(page).press('Enter');
}

test('Enter queues while Claude continues by itself, and Send now reaches it at once @packaged', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await startWithBackgroundTasks(page);
  await expect(composer(page)).toHaveAttribute('placeholder', 'Message Claude', {
    timeout: 30_000,
  });

  await expect(composer(page)).toHaveAttribute(
    'placeholder',
    'Queue a message for when this turn ends',
    { timeout: 15_000 },
  );
  await expect(reply(page)).not.toContainText(/Still running in the background|Waiting on/);
  await composer(page).fill('Any news?');
  await composer(page).press('Enter');
  await expect(queued(page)).toHaveText([/Any news\?/]);
  await page.waitForTimeout(1_500);
  await expect(queued(page)).toHaveText([/Any news\?/]);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'queued-while-continuing.png') });

  const handed = page.waitForResponse(
    (response) => response.url().endsWith('/send-now') && response.status() === 202,
  );
  await queued(page).first().hover();
  await queued(page).getByRole('button', { name: 'Send now' }).click();
  await handed;
  await expect(queued(page)).toHaveCount(0);
  await expect(page.locator('.msg.me').filter({ hasText: 'Any news?' })).toBeVisible();
  await expect(page.getByText('Sent · Claude reads it at its next step')).toBeVisible({
    timeout: 2_000,
  });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'sent-while-continuing.png') });
  await expect(reply(page)).toContainText('FIRST-DONE.', { timeout: 15_000 });
  await expect(page.getByText(/prompt=/)).toHaveCount(1);
});

test('Enter goes to Claude at once while only background tasks run', async ({ page }) => {
  test.setTimeout(90_000);
  await startWithBackgroundTasks(page);
  await expect(composer(page)).toHaveAttribute('placeholder', 'Message Claude', {
    timeout: 30_000,
  });
  await composer(page).fill('Any news?');
  await composer(page).press('Enter');
  await expect(page.getByText('Claude took this in')).toBeVisible({ timeout: 2_000 });
  await expect(queued(page)).toHaveCount(0);
});
