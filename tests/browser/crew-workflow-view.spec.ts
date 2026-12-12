import { expect, test, type Page } from '@playwright/test';
import { addSpark, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

const SLOW = 30_000;

let pip: string;

async function saveWorkflow(page: Page) {
  const workflow = {
    id: 'release-check',
    name: 'Release check',
    steps: [
      {
        id: 'tests',
        sparkId: pip,
        prompt: 'Say which checks you would run.',
        dependsOn: [],
        join: 'all',
        onFailure: 'stop',
      },
    ],
  };
  const response = await page.request.put('/api/workflows/release-check', {
    data: { workflow, baseHash: null },
  });
  expect(response.status(), await response.text()).toBe(200);
}

async function removeWorkflows(page: Page) {
  const listed = (await (await page.request.get('/api/workflows')).json()) as {
    workflows: { id: string }[];
  };
  for (const workflow of listed.workflows) {
    await page.request.delete(`/api/workflows/${workflow.id}`, { data: {} });
  }
}

async function openWorkflows(page: Page) {
  await openSparksPage(page);
  await page.getByRole('tab', { name: /^Workflows/ }).click();
  await expect(page.getByRole('list', { name: 'Workflows' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await removeWorkflows(page);
  pip = await addSpark(page, {
    name: 'Pip',
    role: 'Code reviewer',
    instructions: 'Keep it short.',
  });
  await saveWorkflow(page);
});

test.afterEach(async ({ page }) => {
  await removeWorkflows(page);
});

test('a workflow row opens a read-only view, Esc returns to the row and Edit opens the editor', async ({
  page,
}) => {
  await openWorkflows(page);
  const open = page.getByRole('button', { name: 'Open Release check' });

  await open.click();
  const view = page.getByRole('region', { name: 'Workflow Release check' });
  await expect(view.getByRole('heading', { name: 'Release check' })).toBeVisible();
  await expect(view.getByRole('list', { name: 'Steps' })).toContainText(
    'Say which checks you would run.',
  );
  await expect(view.locator('.wf-node')).toHaveCount(1);
  await expect(view).toContainText('Only when you start it.');
  await expect(view).toContainText('Not run yet.');
  await expect(view.getByRole('textbox')).toHaveCount(0);
  await expect(view.getByRole('button', { name: 'Workflows' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(view).toBeHidden();
  await expect(open).toBeFocused();

  await page.keyboard.press('Enter');
  await view.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('tablist', { name: 'Workflow sections' })).toBeVisible();
});

test('Run keeps its chat out of the Chats list, and the Runs tab lists the run and opens its chat', async ({
  page,
}) => {
  await openWorkflows(page);
  await page.getByRole('button', { name: 'Run Release check' }).click();
  const run = page.getByRole('region', { name: 'Run of Release check' });
  await expect(run.locator('.wf-run-live')).toContainText('Done', { timeout: SLOW });

  await openChats(page);
  const chats = page.getByRole('navigation', { name: 'Camps' });
  await expect(chats.getByRole('tab', { name: /^Active/ })).toBeVisible();
  await expect(chats.getByText('Release check')).toHaveCount(0);
  await chats.getByRole('searchbox').fill('Release');
  await expect(chats.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false');
  await expect(chats.getByText('Release check')).toHaveCount(0);

  await openSparksPage(page);
  await page.getByRole('tab', { name: 'Runs', exact: true }).click();
  const rows = page.getByRole('list', { name: 'Runs' }).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Release check');
  await expect(rows.first()).toContainText('Run button');
  await expect(rows.first()).toContainText('Done');

  await rows.first().getByRole('button').click();
  await expect(run).toBeVisible();
  await run.getByRole('button', { name: 'Runs' }).click();
  await expect(rows.first().getByRole('button')).toBeFocused();

  await rows.first().getByRole('button').click();
  await run.getByRole('button', { name: 'Open chat' }).click();
  await expect(
    page.getByRole('main').getByRole('heading', { level: 1, name: 'Release check' }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'Workflow Release check' })).toBeVisible();
  await expect(chats.getByText('Release check')).toHaveCount(0);
});
