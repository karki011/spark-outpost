import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { shoot } from './docs-seed.ts';
import { openChats } from './navigation.ts';

const SHOTS = process.env.WAITING_SHOTS ?? '';
const AGENT = 'Fake provider';

const line = (page: Page) => page.locator('.thread .turn-working').last();
const now = (page: Page) => line(page).locator('.turn-working-now');
const mood = (page: Page) => page.locator('.thread .msg.ai .mood').last();

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function send(page: Page, message: string) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill(message);
  await input.press('Enter');
}

async function watchLabels(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { workingLabels: string[] }).workingLabels = seen;
    const read = () => {
      const shown = document.querySelector('.thread .turn-working-main:not([data-held]) b');
      const label = shown?.textContent ?? '';
      if (label && seen.at(-1) !== label) seen.push(label);
    };
    new MutationObserver(read).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}

const labels = (page: Page) =>
  page.evaluate(() => (window as unknown as { workingLabels: string[] }).workingLabels);

async function clockSeconds(page: Page): Promise<number> {
  const text = (await now(page).textContent()) ?? '';
  return Number(/· (\d+)s$/.exec(text)?.[1] ?? Number.NaN);
}

test('a cold start says Starting, then waits for the agent by name, then writes', async ({
  page,
}) => {
  await send(page, 'Tell me about the wait #coldstart');

  await expect(now(page)).toHaveText('Starting');
  await expect(line(page).locator('.turn-working-main')).toBeVisible();
  await expect(line(page).locator('.activity-scout')).toBeVisible();
  await expect(mood(page)).toHaveText('starting');
  if (SHOTS) await shoot(page, SHOTS, 'working-line-starting', page.locator('.main'));

  await expect(now(page)).toHaveText(new RegExp(`^Waiting for ${AGENT} · \\ds$`), {
    timeout: 10_000,
  });
  await expect(mood(page)).toHaveText(`waiting for ${AGENT}`);
  if (SHOTS) await shoot(page, SHOTS, 'working-line-waiting', page.locator('.main'));

  await expect(now(page)).toHaveText('Writing', { timeout: 15_000 });
  await expect(mood(page)).toHaveText('done', { timeout: 20_000 });
  await expect(page.locator('.thread .turn-working')).toHaveCount(0);
});

test('a reload in the middle of the wait shows the same label and a clock that kept running', async ({
  page,
}) => {
  await send(page, 'Wait through a reload #coldstart');
  await expect(now(page)).toHaveText(new RegExp(`^Waiting for ${AGENT} · [1-9]s$`), {
    timeout: 12_000,
  });
  const before = await clockSeconds(page);

  await page.reload();
  await expect(now(page)).toHaveText(new RegExp(`^Waiting for ${AGENT} · \\ds$`));
  expect(await clockSeconds(page)).toBeGreaterThanOrEqual(before);
  await expect(mood(page)).toHaveText('done', { timeout: 20_000 });
});

test('a turn whose prompt goes out at once never shows Starting', async ({ page }) => {
  await openChats(page);
  await watchLabels(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Answer at once');
  await input.press('Enter');
  await expect(mood(page)).toHaveText('done', { timeout: 20_000 });

  const shown = await labels(page);
  expect(shown[0]).toBe(`Waiting for ${AGENT}`);
  expect(shown).toContain('Writing');
  expect(shown).not.toContain('Starting');
});
