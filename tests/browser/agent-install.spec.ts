import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  BROKEN_AGENT,
  UNCHECKED,
  installedCopy,
  publishAgents,
  startAgentDownloads,
  type AgentDownloads,
} from './agent-download-kit.ts';
import { clickSettings } from './command-menu.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

test.skip(process.platform !== 'darwin', 'Spark installs agents only on a Mac.');
test.setTimeout(180_000);

let downloads: AgentDownloads;

test.beforeAll(async () => {
  downloads = await startAgentDownloads();
});

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test.afterAll(async ({ request }) => {
  await downloads.close();
  await resetTestDatabase({ onboarded: true });
  await publishAgents(request, []);
});

async function openProviders(page: Page) {
  await openChats(page);
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'AI providers' });
  const add = dialog.locator('[data-agent="new"]');
  const group = dialog.locator('summary').filter({ hasText: 'Agents' });
  await expect(async () => {
    if (!(await add.isVisible())) await group.click();
    await expect(add).toBeVisible({ timeout: 1000 });
  }).toPass();
  return dialog;
}

async function openAddAgent(page: Page) {
  const providers = await openProviders(page);
  await providers.locator('[data-agent="new"]').click();
  return { providers, detail: providers.getByRole('region', { name: 'Add an agent' }) };
}

test('an agent is found, survives a damaged download, installs and starts a chat', async ({
  page,
}) => {
  await publishAgents(page.request, [UNCHECKED, downloads.entry('1.0.0')]);
  const { detail } = await openAddAgent(page);

  const unchecked = detail.locator('[data-registry-id="unchecked-agent"]');
  await expect(unchecked).toContainText('No checksum');
  await expect(unchecked.getByRole('link')).toHaveAttribute(
    'href',
    'https://example.com/unchecked',
  );
  await expect(unchecked.getByRole('button')).toHaveCount(0);

  await detail.getByRole('searchbox', { name: 'Search agents' }).fill('spark tests');
  await expect(detail.getByRole('listitem')).toHaveCount(1);
  const install = detail.getByRole('button', { name: 'Install… Fixture Agent' });
  await install.click();
  const panel = detail.getByRole('group', { name: 'Install Fixture Agent' });
  await expect(panel).toContainText(/localhost:\d+/);
  await expect(panel).toContainText(/[0-9a-f]{64}/);
  await expect(panel).toContainText('fixture-agent acp');

  downloads.damageNext();
  await panel.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(panel).toContainText('stopped while checking the download', { timeout: 30_000 });
  await expect(panel).toContainText('doesn’t match the checksum');
  expect(await installedCopy(page.request)).toBeNull();

  await panel.getByRole('button', { name: 'Try again' }).click();
  await panel.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(panel).toContainText('Installed Fixture Agent 1.0.0', { timeout: 60_000 });
  await expect(panel).toContainText('Offers 2 models');
  const copy = await installedCopy(page.request);
  expect(existsSync(copy!.command)).toBe(true);

  await panel.getByRole('button', { name: 'Start a chat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Not reviewed by Spark').first()).toBeVisible();
});

test('an update that fails keeps the old version; then it updates, reinstalls and is removed', async ({
  page,
}) => {
  await publishAgents(page.request, [downloads.entry('1.0.0')]);
  const { detail: adding } = await openAddAgent(page);
  await adding.getByRole('button', { name: 'Install… Fixture Agent' }).click();
  await adding.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(adding).toContainText('Installed Fixture Agent 1.0.0', { timeout: 60_000 });
  const first = (await installedCopy(page.request))!;

  const openUpdate = async (version: string) => {
    const { providers, detail } = await openAddAgent(page);
    const row = detail.locator('[data-registry-id="fixture-agent"]');
    await expect(row).toContainText(`Update to ${version}`);
    await row.getByRole('button', { name: 'Open Fixture Agent' }).click();
    const agent = providers.getByRole('region', { name: 'Fixture Agent' });
    await agent.getByRole('button', { name: 'Update…' }).click();
    const panel = agent.getByRole('group', { name: 'Fixture Agent version change' });
    await expect(panel).toContainText('keeps 1.0.0 until it passes');
    await panel.getByRole('button', { name: 'Update', exact: true }).click();
    return { providers, agent, panel };
  };

  await publishAgents(page.request, [downloads.entry('1.1.0', BROKEN_AGENT)]);
  const failed = await openUpdate('1.1.0');
  await expect(failed.panel).toContainText('You still have 1.0.0', { timeout: 60_000 });
  await expect(failed.panel).toContainText('Ask its maker');
  expect(await installedCopy(page.request)).toEqual(first);
  await expect.poll(() => existsSync(join(dirname(first.folder), '1.1.0'))).toBe(false);
  expect(existsSync(first.command)).toBe(true);

  await publishAgents(page.request, [downloads.entry('1.2.0')]);
  const { providers, agent, panel } = await openUpdate('1.2.0');
  await expect(panel).toContainText('Updated Fixture Agent to 1.2.0', { timeout: 60_000 });
  await expect(agent).toContainText('1.2.0 installed');
  const second = (await installedCopy(page.request))!;
  expect(second.folder).toBe(join(dirname(first.folder), '1.2.0'));
  await expect.poll(() => existsSync(first.folder), { timeout: 15_000 }).toBe(false);

  rmSync(second.command);
  await openProviders(page);
  const tile = providers.locator('.ptile[data-agent]').filter({ hasText: 'Fixture Agent' });
  await expect(tile).toContainText('Missing file');
  await tile.click();
  await agent.getByRole('button', { name: 'Reinstall 1.2.0' }).click();
  await expect(agent).toContainText('Reinstalled Fixture Agent 1.2.0', { timeout: 60_000 });
  expect(existsSync(second.command)).toBe(true);

  const hold = agent.getByRole('button', { name: 'Hold to remove Fixture Agent' });
  await hold.focus();
  await page.keyboard.down(' ');
  await expect(tile).toHaveCount(0, { timeout: 10_000 });
  await expect(agent).toHaveCount(0);
  await page.keyboard.up(' ');
  await expect.poll(() => existsSync(dirname(second.folder)), { timeout: 15_000 }).toBe(false);
});
