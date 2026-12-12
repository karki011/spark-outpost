import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { allowed, ME, openAsHosted } from './hosted-support.ts';

const ADMIN = { ...ME, email: 'admin@example.com', name: 'Test Admin', role: 'admin' };
const KEY = 'sk-ant-api03-browser-test-only';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function noPageScroll(page: Page) {
  const root = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(root.scroll).toBe(root.client);
}

async function openProviders(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Manage Team Spark' });
  await nav.getByRole('button', { name: 'AI providers' }).click();
  await expect(nav.getByRole('button', { name: 'AI providers' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  return page.getByRole('main', { name: 'AI providers' });
}

test('an admin adds and removes a provider key without seeing it again', async ({ page }) => {
  const requests = await openAsHosted(page, ADMIN);
  const nav = page.getByRole('navigation', { name: 'Manage Team Spark' });
  await expect(nav).toContainText('admin');
  await expect(nav.getByRole('button', { name: 'Runs' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('main', { name: 'Spark Run' })).toBeVisible();

  const providers = await openProviders(page);
  const list = providers.getByRole('list', { name: 'AI providers' });
  const claude = list.getByRole('listitem', { name: 'Claude' });
  await expect(claude).toContainText('No key');
  await expect(list.getByRole('listitem', { name: 'Z.ai' })).toContainText('No key');

  await claude.getByRole('button', { name: 'Add Claude key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a Claude key' });
  const field = dialog.getByRole('textbox', { name: 'API key' });
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill(KEY);
  await dialog.getByRole('button', { name: 'Save key' }).click();
  await expect(dialog).toBeHidden();
  await expect(claude).toContainText('Key set');
  await expect(claude.getByRole('button', { name: 'Replace Claude key' })).toBeFocused();
  await expect(page.locator('body')).not.toContainText(KEY);
  expect(await page.content()).not.toContain(KEY);

  await claude.getByRole('button', { name: 'Remove Claude key' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove the Claude key?' });
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(claude).toContainText('No key');
  await expect(claude.getByRole('button', { name: 'Add Claude key' })).toBeFocused();

  await nav.getByRole('button', { name: 'Runs' }).click();
  await expect(page.getByRole('main', { name: 'Spark Run' })).toBeVisible();
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test('a slow removal never closes the key dialog opened after it', async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/spark-run/providers/claude/key', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await held;
    return route.fallback();
  });
  await openAsHosted(page, ADMIN);
  const providers = await openProviders(page);
  const claude = providers.getByRole('listitem', { name: 'Claude' });
  await claude.getByRole('button', { name: 'Add Claude key' }).click();
  await page.getByRole('textbox', { name: 'API key' }).fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(claude).toContainText('Key set');

  await claude.getByRole('button', { name: 'Remove Claude key' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove the Claude key?' });
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await providers.getByRole('button', { name: 'Add Z.ai key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a Z.ai key' });
  await dialog.getByRole('textbox', { name: 'API key' }).fill('typed-while-removing');
  release();
  await expect(claude).toContainText('No key');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'API key' })).toHaveValue(
    'typed-while-removing',
  );
});

test('a member sees Runs and Agent access and never asks for providers', async ({ page }) => {
  const requests = await openAsHosted(page);
  await expect(page.getByRole('main', { name: 'Spark Run' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Manage Team Spark' });
  await expect(nav.getByRole('button')).toHaveText(['Runs', 'Agent access']);
  await expect(page.getByText('AI providers')).toHaveCount(0);
  expect(requests.some((request) => request.includes('/providers'))).toBe(false);
});

test('New run picks the agent and its model', async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/spark-run/new-run' && request.method() === 'POST') {
      sent.push(request.postDataJSON() as Record<string, unknown>);
    }
  });
  await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await main.getByRole('button', { name: 'New run' }).click();
  const form = main.getByRole('complementary', { name: 'New run' });
  const agent = form.getByRole('button', { name: 'Agent' });
  await expect(agent).toHaveText(/Claude · Default/);
  await agent.click();
  await page.getByRole('menuitemradio', { name: /Z\.ai · GLM-5\.3$/ }).click();
  await expect(agent).toHaveText(/Z\.ai · GLM-5\.3/);
  await form.getByRole('textbox', { name: 'Task' }).fill('Tidy the footer');
  await form.getByRole('button', { name: 'Start' }).click();
  const panel = main.getByRole('complementary', { name: 'Tidy the footer' });
  await expect(panel.getByRole('list', { name: 'Conversation' })).toContainText('Tidy the footer');
  expect(sent).toEqual([expect.objectContaining({ agent: 'zai', model: 'opus' })]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  test('the providers section and the agent picker fit the screen', async ({ page }) => {
    await openAsHosted(page, ADMIN);
    const providers = await openProviders(page);
    await expect(providers.getByRole('listitem', { name: 'Claude' })).toBeVisible();
    await noPageScroll(page);
    await expect(providers.getByRole('button', { name: 'Add Z.ai key' })).toBeInViewport();

    const nav = page.getByRole('navigation', { name: 'Manage Team Spark' });
    await nav.getByRole('button', { name: 'Runs' }).click();
    const main = page.getByRole('main', { name: 'Spark Run' });
    await main.getByRole('button', { name: 'New run' }).click();
    const form = main.getByRole('dialog', { name: 'New run' });
    await expect(form.getByRole('button', { name: 'Agent' })).toBeVisible();
    await noPageScroll(page);
  });
});
