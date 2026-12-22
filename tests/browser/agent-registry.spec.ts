import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  customAgentListSchema,
  customAgentSchema,
  type AgentInstall,
  type RegistryAgent,
  type RegistryAgentList,
} from '../../packages/contracts/src/index.ts';
import {
  agentInstall,
  installPreview,
  registryAgent,
} from '../../apps/web/src/providers/agents/agent-install-fixtures.ts';
import { clickSettings } from './command-menu.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { animationsSettled } from './settle.ts';

const FIXTURE = join(import.meta.dirname, '../../apps/server/test/fake-custom-agent.ts');
const NO_CHECKSUM = registryAgent({
  registryId: 'cursor',
  name: 'Cursor',
  maker: 'Cursor',
  method: null,
  refusal: { code: 'no_checksum', link: 'https://example.com/cursor' },
});
const KIRO = registryAgent({
  registryId: 'kiro',
  name: 'Kiro',
  maker: 'Amazon',
  version: '3.10.2',
});

interface FakeInstalls {
  agents: RegistryAgent[];
  state: RegistryAgentList['state'];
  installs: AgentInstall[];
  confirmed: unknown;
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function fakeInstalls(page: Page): Promise<FakeInstalls> {
  const fake: FakeInstalls = {
    agents: [NO_CHECKSUM, registryAgent(), KIRO],
    state: 'ok',
    installs: [],
    confirmed: null,
  };
  const list = (): RegistryAgentList => ({
    state: fake.state,
    fetchedAt: '2026-12-21T10:00:00.000Z',
    agents: fake.agents,
  });
  const api = '**/api/custom-agents';
  await page.route(`${api}/registry`, (route) => route.fulfill({ json: list() }));
  await page.route(`${api}/registry/refresh`, (route) => {
    fake.state = 'ok';
    return route.fulfill({ json: list() });
  });
  await page.route(`${api}/registry/*/preview`, (route) =>
    route.fulfill({ json: installPreview() }),
  );
  await page.route(`${api}/registry/*/install`, (route) => {
    fake.confirmed = route.request().postDataJSON();
    fake.installs = [agentInstall()];
    return route.fulfill({ status: 202, json: fake.installs[0] });
  });
  await page.route(`${api}/installs`, (route) =>
    route.fulfill({ json: { installs: fake.installs } }),
  );
  await page.route(`${api}/installs/*/cancel`, (route) => {
    fake.installs = [agentInstall({ state: 'cancelled' })];
    return route.fulfill({ json: fake.installs[0] });
  });
  return fake;
}

async function openAddAgent(page: Page) {
  await openChats(page);
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'AI providers' });
  await dialog.locator('summary').filter({ hasText: 'Agents' }).click();
  await dialog.locator('[data-agent="new"]').click();
  return dialog.getByRole('region', { name: 'Add an agent' });
}

test('a registry agent is found, confirmed, installed and opened in a chat', async ({ page }) => {
  const created = await page.request.post('/api/custom-agents', {
    data: { name: 'goose', command: process.execPath, args: [FIXTURE] },
  });
  const saved = customAgentSchema.parse(await created.json());
  await page.request.post(`/api/custom-agents/${saved.id}/test`, { data: {} });
  const fake = await fakeInstalls(page);
  await page.route('**/api/custom-agents', async (route) => {
    const response = await route.fetch();
    const { agents } = customAgentListSchema.parse(await response.json());
    const done = fake.installs[0]?.state === 'done';
    const shown = agents.map((agent) => ({ ...agent, source: 'registry', registryId: 'goose' }));
    await route.fulfill({ json: { agents: done ? shown : [] } });
  });
  await page.route('**/api/custom-agents/installed', (route) =>
    route.fulfill({ json: { agents: [] } }),
  );

  const detail = await openAddAgent(page);
  await detail.getByRole('searchbox', { name: 'Search agents' }).fill('block');
  await expect(detail.getByRole('listitem')).toHaveCount(1);
  await detail.getByRole('button', { name: 'Install… goose' }).click();
  const panel = detail.getByRole('group', { name: 'Install goose' });
  await expect(panel).toBeFocused();
  await expect(panel).toContainText('ab'.repeat(32));
  await expect(panel).toContainText('downloads.example.com');
  await animationsSettled(page);
  const results = await new AxeBuilder({ page })
    .include('.agent-detail')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(results.violations).toEqual([]);

  await panel.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(panel.getByRole('progressbar', { name: 'goose download' })).toBeVisible();
  expect(fake.confirmed).toMatchObject({ version: '1.63.0', sha256: 'ab'.repeat(32) });

  fake.agents = fake.agents.map((agent) =>
    agent.registryId === 'goose'
      ? { ...agent, installed: { agentId: saved.id, version: '1.63.0', updateAvailable: null } }
      : agent,
  );
  fake.installs = [
    agentInstall({
      state: 'done',
      agentId: saved.id,
      test: { problem: null, message: 'Started.' },
      finishedAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  ];
  await expect(panel).toContainText('Installed goose 1.63.0');
  await panel.getByRole('button', { name: 'Start a chat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Not reviewed by Spark').first()).toBeVisible();
});

test('a running install survives leaving the page and can be cancelled', async ({ page }) => {
  const fake = await fakeInstalls(page);
  const detail = await openAddAgent(page);
  await detail.getByRole('button', { name: 'Install… goose' }).click();
  await detail.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(detail.getByRole('progressbar')).toBeVisible();

  await detail.getByRole('button', { name: 'Back to AI providers' }).click();
  fake.installs = [agentInstall({ receivedBytes: 30 * 1024 * 1024 })];
  await page.locator('[data-agent="new"]').click();
  await expect(detail.getByText('30.0 MB of 50.0 MB')).toBeVisible();
  await detail.getByRole('button', { name: 'Cancel' }).click();
  await expect(detail.getByRole('button', { name: 'Install… goose' })).toBeFocused();
});

test('tabs, refusals and the offline state work with the keyboard', async ({ page }) => {
  const fake = await fakeInstalls(page);
  fake.state = 'unavailable';
  const detail = await openAddAgent(page);
  await detail.getByRole('button', { name: 'Try again' }).click();

  const refused = detail.locator('[data-registry-id="cursor"]');
  await expect(refused).toContainText('No checksum');
  await expect(refused.getByRole('link', { name: 'Get it from Cursor' })).toHaveAttribute(
    'href',
    'https://example.com/cursor',
  );
  await expect(refused.getByRole('button')).toHaveCount(0);

  await detail.getByRole('button', { name: 'Install… Kiro' }).press('Enter');
  await expect(detail.getByRole('group', { name: 'Install Kiro' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(detail.getByRole('button', { name: 'Install… Kiro' })).toBeFocused();

  await detail.getByRole('tab', { name: 'From the registry' }).press('ArrowRight');
  await expect(detail.getByRole('tab', { name: 'Your own command' })).toBeFocused();
  await expect(detail.getByRole('heading', { name: 'Found on this Mac' })).toBeVisible();
});
