import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

async function openSection(page: Page) {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Assistant' })
    .click();
  await page.locator('summary').filter({ hasText: 'Advanced assistant settings' }).click();
  return page.getByRole('dialog', { name: 'Assistant' });
}

async function pick(page: Page, picker: string, choice: RegExp) {
  await page.getByRole('button', { name: picker }).click();
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/spark-assistant/settings') && response.ok(),
  );
  await page
    .getByRole('menu', { name: picker })
    .getByRole('menuitemradio', { name: choice })
    .click();
  await saved;
}

test('Spark assistant starts on the fast model and keeps the provider, model and effort picked', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
  const section = await openSection(page);
  const model = section.getByRole('button', { name: 'Ask Spark model' });
  await expect(section.getByRole('button', { name: 'Ask Spark provider' })).toHaveText(
    'Same as default chat provider',
  );
  await expect(model).toHaveText('Fast (recommended)');
  await expect(model).toHaveAccessibleDescription(
    'Claude offers no faster model here, so Ask Spark uses its default model.',
  );

  await pick(page, 'Ask Spark provider', /^Codex/);
  await expect(model).toHaveAccessibleDescription('Ask Spark answers with GPT-6 Luna.');
  await expect(section.getByRole('button', { name: 'Ask Spark effort' })).toHaveText(
    'Fast default (medium)',
  );
  await expect(
    section.getByRole('button', { name: 'Ask Spark effort' }),
  ).toHaveAccessibleDescription('Ask Spark thinks at medium effort.');

  await pick(page, 'Ask Spark effort', /^high/);
  await expect(
    section.getByRole('button', { name: 'Ask Spark effort' }),
  ).toHaveAccessibleDescription('Ask Spark thinks at high effort.');

  await page.reload();
  const again = await openSection(page);
  await expect(again.getByRole('button', { name: 'Ask Spark provider' })).toHaveText('Codex');
  await expect(again.getByRole('button', { name: 'Ask Spark effort' })).toHaveText('high');
  const saved = await (await page.request.get('/api/spark-assistant/settings')).json();
  expect(saved.settings).toEqual({
    provider: 'codex',
    modelChoice: 'fast',
    model: null,
    effort: 'high',
    acts: 'manual',
  });
  await expect(again.getByText(/key facts/i)).toHaveCount(0);
});

test('Clear history asks first and leaves About me alone', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'], catalog: true });
  await page.request.post('/api/spark-assistant', { data: {} });
  await page.request.put('/api/about-me', { data: { text: 'I prefer short answers' } });
  const section = await openSection(page);
  await expect(section.getByText('Nothing asked yet.')).toBeVisible();

  await section.getByRole('button', { name: 'Clear history…' }).click();
  const confirm = section.getByRole('button', { name: 'Clear history', exact: true });
  await expect(confirm).toBeVisible();
  await expect(section.getByRole('switch')).toHaveCount(0);
  await section.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);

  await section.getByRole('button', { name: 'Clear history…' }).click();
  const cleared = page.waitForResponse(
    (response) => response.url().endsWith('/api/spark-assistant/clear') && response.ok(),
  );
  await section.getByRole('button', { name: 'Clear history', exact: true }).click();
  await cleared;
  const events = await (await page.request.get('/api/spark-assistant/events')).json();
  expect(events.events).toMatchObject([{ kind: 'history_cleared' }]);
  const aboutMe = await (await page.request.get('/api/about-me')).json();
  expect(aboutMe.lines).toMatchObject([{ text: 'I prefer short answers' }]);
});

test('View conversation opens the hidden Ask Spark chat read-only', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'], catalog: true });
  await page.request.post('/api/spark-assistant', { data: {} });
  const section = await openSection(page);
  await section.getByRole('button', { name: 'View conversation' }).click();
  await expect(section).toHaveCount(0);
  const activity = page.getByRole('region', { name: 'Ask Spark activity' });
  await expect(activity).toContainText('Ask Spark’s conversation is read-only here.');
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
});
