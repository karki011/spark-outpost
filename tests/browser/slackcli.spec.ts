import { expect, test } from '@playwright/test';
import { connectorCard, connectorHead, connectorStatus } from './connector-cards.ts';
import { resetTestDatabase } from './database.ts';
import { clickSettings } from './command-menu.ts';

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.request.delete('/api/slackcli');
});

test.afterEach(async ({ page }) => {
  await page.request.delete('/api/slackcli');
});

test('Settings installs slackcli, signs in and removes it again', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  await page.getByRole('tab', { name: 'Connectors' }).click();
  const card = connectorCard(page, 'slackcli');
  await connectorHead(card).click();
  await expect(card).toContainText('an unofficial tool');
  await expect(
    card.getByRole('button', { name: 'More about slackcli', exact: true }),
  ).toBeVisible();

  await card.getByRole('button', { name: 'Install slackcli' }).click();
  await expect(connectorStatus(card)).toHaveText('Installed. Sign in to Slack to finish.');
  await expect(card.getByRole('button', { name: 'Check again' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Uninstall slackcli' })).toBeVisible();

  await card.getByRole('button', { name: 'Sign in to Slack', exact: true }).click();
  await expect(connectorStatus(card)).toHaveText('Signed in to Acme as alice');
  await expect(card).toContainText('Agents can use Slack: Acme (default), Side Project');

  await card.getByRole('button', { name: 'Uninstall slackcli' }).click();
  await expect(card.getByRole('button', { name: 'Install slackcli' })).toBeVisible();
});
