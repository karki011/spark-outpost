import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { resetWithAgents } from './project-chat-kit.ts';

const SHOTS = process.env.SPARK_WORKING_LINE_SHOTS ?? 'test-results/working-line-fit';
const shot = (name: string) => `${SHOTS}/working-line-${name}.png`;

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

test.afterEach(async ({ page }) => {
  await page.request.delete('/api/workflows/review-flow', { data: {} });
});

async function send(page: Page, text: string) {
  await openChats(page);
  await page.getByRole('button', { name: 'New thread' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await expect(input).toBeFocused();
  await input.fill(text);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await input.press('Enter');
}

async function threadOverflow(page: Page) {
  return page
    .locator('.thread')
    .first()
    .evaluate((thread) => thread.scrollWidth - thread.clientWidth);
}

async function widthOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => element.getBoundingClientRect().width);
}

async function narrowPane(page: Page, width: number) {
  await page
    .locator('.thread-wrap')
    .first()
    .evaluate((wrap, px) => {
      wrap.style.width = `${px}px`;
      wrap.style.flexGrow = '1';
    }, width);
  expect(await widthOf(page, '.thread')).toBe(width);
}

test('the working line fits a narrow pane and keeps its step label', async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  const created = await page.request.post('/api/teammates', {
    data: { name: 'Pip', role: 'Code reviewer', instructions: 'Point to the file and line.' },
  });
  expect(created.status()).toBe(201);
  const sparks = (await (await page.request.get('/api/teammates')).json()) as {
    teammates: { id: string; name: string }[];
  };
  const pip = sparks.teammates.find((entry) => entry.name === 'Pip')!;
  const step = { id: 'first', sparkId: pip.id, prompt: 'Look slowly #slow.', dependsOn: [] };
  const workflow = {
    id: 'review-flow',
    name: 'Review flow',
    steps: [{ ...step, join: 'all', onFailure: 'stop' }],
  };
  const saved = await page.request.put('/api/workflows/review-flow', {
    data: { workflow, baseHash: null },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  await page.setViewportSize({ width: 1280, height: 900 });
  await send(page, '@review-flow review the login change slowly #slow');

  const line = page.locator('.turn-working');
  await expect(line.locator('b')).toHaveText('Waiting on Pip', { timeout: 30_000 });
  await expect(line.getByRole('button', { name: 'View what the Sparks are doing' })).toBeVisible();
  await expect(line.getByRole('button', { name: 'Stop Pip' })).toBeVisible();
  await expect(line.locator('.turn-working-turn')).toBeVisible();

  await page
    .locator('section[data-turn]')
    .first()
    .screenshot({ path: shot('wide') });

  for (const width of [520, 360]) {
    await narrowPane(page, width);
    await page
      .locator('.thread-wrap')
      .first()
      .screenshot({ path: shot(`pane-${width}`) });
    await expect(line.getByRole('button', { name: 'Stop Pip' })).toBeVisible();
    const stop = line.getByRole('button', { name: 'Esc stops the turn' });
    await expect(stop).toBeVisible();
    await expect(stop).toBeEnabled();
    expect(await threadOverflow(page)).toBeLessThanOrEqual(0);
    expect(await widthOf(page, '.turn-working-now')).toBeGreaterThan(60);
  }
  await expect(line.locator('.turn-working-turn')).toBeHidden();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .include('.turn-working')
        .analyze()
    ).violations,
  ).toEqual([]);
});

test('a turn waiting on a background task keeps a working line with a stop', async ({ page }) => {
  test.slow();
  await resetWithAgents();
  await page.setViewportSize({ width: 1400, height: 900 });
  await send(page, 'Run the tests #build #backgroundshell');

  const strip = page.locator('.msg.ai').last().getByRole('region', { name: 'Background tasks' });
  await expect(strip.getByRole('button', { name: 'Background task details' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(strip.locator('.bgt-tally')).toHaveCount(0);
  const line = page.locator('.turn-working');
  await expect(line.locator('b')).toHaveText('Waiting on 1 background task');
  await expect(line.getByRole('button', { name: 'Esc to stop' })).toBeEnabled();
  await page
    .locator('.msg.ai')
    .last()
    .screenshot({ path: shot('background') });
});
