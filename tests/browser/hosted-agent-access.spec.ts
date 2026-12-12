import { expect, test, type Page, type Route } from '@playwright/test';
import type { AgentToken, CreateAgentTokenRequest } from '../../packages/contracts/src/index.ts';
import { resetTestDatabase } from './database.ts';
import { allowed, openAsHosted } from './hosted-support.ts';

const SECRET = 'spark_agent_browser-test-only-secret';
const SIGNING_KEY = 'browser-test-only-signing-key';
const REPOSITORIES = [
  { id: 'repo-web', name: 'acme/web' },
  { id: 'repo-api', name: 'acme/api' },
];

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function fakeAgentTokens(page: Page) {
  const tokens: AgentToken[] = [];
  const created: CreateAgentTokenRequest[] = [];
  await page.route('**/api/spark-run/new-run', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    return route.fulfill({ response, json: { ...body, repositories: REPOSITORIES } });
  });
  await page.route('**/api/hosted/agent-tokens', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { tokens } });
    const ask = route.request().postDataJSON() as CreateAgentTokenRequest;
    created.push(ask);
    const token: AgentToken = {
      id: crypto.randomUUID(),
      name: ask.name,
      repositories: ask.repositories,
      scopes: ask.scopes,
      pullRequests: ask.pullRequests,
      owner: 'Test Member',
      yours: true,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      expiresAt: new Date(Date.now() + ask.days * 86_400_000).toISOString(),
    };
    tokens.push(token);
    return route.fulfill({
      status: 201,
      json: { token, secret: SECRET, signingKey: SIGNING_KEY },
    });
  });
  await page.route('**/api/hosted/agent-tokens/*', (route: Route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop();
    const index = tokens.findIndex((token) => token.id === id);
    if (index < 0) return route.fulfill({ status: 404, json: { error: 'Token not found.' } });
    tokens.splice(index, 1);
    return route.fulfill({ status: 204 });
  });
  return created;
}

test('a member creates an agent token, sees it once and revokes it', async ({ page }) => {
  const created = await fakeAgentTokens(page);
  const requests = await openAsHosted(page);
  const nav = page.getByRole('navigation', { name: 'Manage Team Spark' });
  await nav.getByRole('button', { name: 'Agent access' }).click();
  await expect(nav.getByRole('button', { name: 'Agent access' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const main = page.getByRole('main', { name: 'Agent access' });
  await expect(main.getByText('No agent tokens yet.')).toBeVisible();

  const opener = main.getByRole('button', { name: 'Create agent token' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Create an agent token' });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await name.fill('Release bot');
  const create = dialog.getByRole('button', { name: 'Create token' });
  await expect(create).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'acme/web' }).check();
  await expect(dialog.getByRole('checkbox', { name: 'Start runs' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Read runs' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Follow up and stop' })).toBeChecked();
  const pulls = dialog.getByRole('checkbox', { name: 'May open pull requests' });
  await expect(pulls).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Start runs' }).uncheck();
  await expect(pulls).toBeDisabled();
  await expect(dialog.getByText('Needs Start runs.')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Start runs' }).check();
  await expect(pulls).toBeEnabled();
  await expect(dialog.getByRole('radio', { name: '30 days' })).toBeChecked();
  await create.click();

  const ready = page.getByRole('dialog', { name: 'Release bot is ready' });
  const secret = ready.getByRole('textbox', { name: 'Token' });
  await expect(secret).toBeFocused();
  await expect(secret).toHaveValue(/^spark_agent_/);
  await expect(ready.getByRole('textbox', { name: 'Signing key' })).toHaveValue(SIGNING_KEY);
  await expect(ready).toContainText('Copy it now. Spark won’t show it again.');
  await expect(ready).toContainText('X-Spark-Signature');
  expect(created).toEqual([
    {
      name: 'Release bot',
      repositories: ['repo-web'],
      scopes: ['run:create', 'run:read', 'run:followup'],
      pullRequests: false,
      days: 30,
    },
  ]);

  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(ready).toBeVisible();
  await expect(secret).toBeFocused();
  await ready.getByRole('button', { name: 'Done' }).click();
  await expect(ready).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.locator('body')).not.toContainText(SECRET);
  expect(await page.content()).not.toContain(SECRET);

  const row = main.getByRole('listitem', { name: 'Release bot' });
  await expect(row).toContainText('acme/web');
  await expect(row).toContainText('Start runs, Read runs, Follow up and stop');
  await expect(row).toContainText('never used');
  await expect(row).toContainText('Active');

  const revoke = row.getByRole('button', { name: 'Revoke Release bot' });
  await revoke.click();
  const confirm = page.getByRole('alertdialog', { name: 'Revoke Release bot?' });
  await expect(confirm).toContainText('The agent using it is refused at once.');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(revoke).toBeFocused();

  await revoke.click();
  await confirm.getByRole('button', { name: 'Revoke' }).click();
  await expect(row).toBeHidden();
  await expect(main.getByText('No agent tokens yet.')).toBeVisible();
  await expect(opener).toBeFocused();

  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test('Esc closes the create dialog and puts focus back on Create agent token', async ({ page }) => {
  await fakeAgentTokens(page);
  await openAsHosted(page);
  await page
    .getByRole('navigation', { name: 'Manage Team Spark' })
    .getByRole('button', { name: 'Agent access' })
    .click();
  const opener = page.getByRole('button', { name: 'Create agent token' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Create an agent token' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
