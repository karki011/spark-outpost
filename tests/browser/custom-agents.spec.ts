import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { formatArgs } from '../../apps/web/src/providers/agents/command-line.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';
import { animationsSettled } from './settle.ts';

const FIXTURE = join(import.meta.dirname, '../../apps/server/test/fake-custom-agent.ts');

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openProviders(page: Page) {
  await openChats(page);
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'AI providers' });
  await dialog.locator('summary').filter({ hasText: 'Agents' }).click();
  return dialog;
}

async function openCommandForm(providers: Locator) {
  await providers.locator('[data-agent="new"]').click();
  const detail = providers.getByRole('region', { name: 'Add an agent' });
  await detail.getByRole('tab', { name: 'Your own command' }).click();
  return detail;
}

async function addAgent(providers: Locator, name: string, env: [string, string] | null = null) {
  const detail = await openCommandForm(providers);
  await expect(detail.getByRole('heading', { name: 'Found on this Mac' })).toBeVisible();
  await expect(detail).toContainText('No known agents found.');
  await detail.getByLabel('Name').fill(name);
  await detail.getByRole('textbox', { name: 'Command' }).fill(process.execPath);
  await detail.getByLabel('Arguments').fill(formatArgs([FIXTURE]));
  if (env) {
    await detail.getByRole('button', { name: 'Add variable' }).click();
    await detail.getByLabel('Variable name').fill(env[0]);
    await detail.getByLabel(`Value of ${env[0]}`).fill(env[1]);
  }
  await detail.getByRole('button', { name: 'Add and test' }).click();
  return providers.getByRole('region', { name });
}

test('an agent added by its command is tested, offers its defaults and can be removed', async ({
  page,
}) => {
  const providers = await openProviders(page);
  await expect(providers.locator('summary').filter({ hasText: 'Agents' })).toBeVisible();

  const detail = await addAgent(providers, 'Fake Agent');
  await expect(detail.locator('.pchip')).toHaveText('Connected · ACP agent', { timeout: 30_000 });
  await expect(detail).toContainText('Started and answered ACP');
  await expect(detail).toContainText('Offers 2 models');
  await expect(detail.getByRole('button', { name: /Fake Agent model/ })).toBeVisible();
  await expect(detail.getByRole('note').first()).toContainText('ran without review');

  await animationsSettled(page);
  const results = await new AxeBuilder({ page })
    .include('.agent-detail')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations).toEqual([]);

  await detail.getByRole('button', { name: 'Back to AI providers' }).click();
  const tile = providers.locator('.ptile[data-agent]').filter({ hasText: 'Fake Agent' });
  await expect(tile).toContainText('Connected · ACP agent');
  await tile.click();

  const hold = detail.getByRole('button', { name: 'Hold to remove Fake Agent' });
  await hold.focus();
  await page.keyboard.down(' ');
  await expect(providers.locator('summary').filter({ hasText: 'Agents' })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.up(' ');
  await expect(
    providers.locator('.ptile[data-agent]').filter({ hasText: 'Fake Agent' }),
  ).toHaveCount(0);
});

test('an agent that needs sign-in opens its own login in a terminal', async ({ page }) => {
  const providers = await openProviders(page);

  const detail = await addAgent(providers, 'Signed Out', ['FAKE_CUSTOM_SIGNED_OUT', '1']);
  await expect(detail.locator('.pchip')).toHaveText('Needs sign-in', { timeout: 30_000 });

  await detail.getByRole('button', { name: 'Log in to Signed Out' }).click();
  const terminal = detail.getByRole('region', { name: 'Terminal' });
  await expect(terminal).toContainText('Sign in to Signed Out');
  await expect(terminal.locator('code')).toContainText(FIXTURE);
  await expect(terminal.locator('code')).toContainText(/ login$/);
});

test('a command that does not speak ACP says why', async ({ page }) => {
  const providers = await openProviders(page);
  const detail = await openCommandForm(providers);
  await detail.getByLabel('Name').fill('Nothing');
  await detail.getByRole('textbox', { name: 'Command' }).fill('/no/such/agent');
  await detail.getByRole('button', { name: 'Add and test' }).click();

  const saved = providers.getByRole('region', { name: 'Nothing' });
  await expect(saved).toContainText('Spark couldn’t find /no/such/agent.', { timeout: 30_000 });
  await expect(saved.locator('.pchip')).toHaveText('Test failed');
});
