import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { inbox, pull, stubInbox, type Json } from './github-page-support.ts';
import { expectAxeClean } from './github-review-support.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openGitHub(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  return page.getByRole('main', { name: 'GitHub' });
}

const PROJECT = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const MISSING = { path: '~/code/api', missing: true, clones: 1 };

function project(rootPath: string): Json {
  return {
    id: PROJECT,
    name: 'api',
    rootPath,
    displayPath: rootPath,
    createdAt: new Date().toISOString(),
    commandAllowlist: [],
  };
}

test('a pull request whose linked folder is missing says so and locates it again', async ({
  page,
}) => {
  const items = [pull('1', { title: 'Fix export', projectId: PROJECT, folder: MISSING })];
  const body = inbox({ items });
  await stubInbox(page, body);
  const sent: unknown[] = [];
  await page.route(`**/api/projects/${PROJECT}/root`, async (route) => {
    const request = route.request().postDataJSON() as { rootPath: string };
    sent.push(request);
    if (sent.length === 1) {
      return route.fulfill({
        status: 400,
        json: { error: 'That folder is a clone of octo/notes, not acme/api.' },
      });
    }
    body.items = [{ ...items[0], folder: { ...MISSING, missing: false } }];
    return route.fulfill({ json: project(request.rootPath) });
  });
  const main = await openGitHub(page);
  const button = main.locator('.gh-main[data-id="acme/api#1"]');
  const row = main.locator('.gh-row', { has: page.locator('[data-id="acme/api#1"]') });
  await expect(row.locator('.gh-row-folder')).toContainText(
    'Linked at ~/code/api · folder missing',
  );
  await expect(row.getByRole('button', { name: 'Locate…' })).toBeVisible();
  await button.click();
  const pane = main.getByRole('complementary', { name: 'Fix export' });
  await expect(pane).toContainText('Linked at ~/code/api · folder missing');
  await expect(pane).toContainText('The linked folder is missing');
  await expectAxeClean(page);

  const locate = pane.getByRole('button', { name: 'Locate…' });
  await locate.click();
  const dialog = page.getByRole('dialog', { name: 'Locate the project folder' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(
    dialog.getByText('That folder is a clone of octo/notes, not acme/api.'),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(dialog).toBeHidden();
  await expect(pane).not.toContainText('folder missing');
  await expect(row.locator('.gh-row-folder')).toHaveCount(0);
  expect(sent).toHaveLength(2);
});

test('a pull request in a repository that is not linked offers Clone and link', async ({
  page,
}) => {
  await stubInbox(page, inbox({ items: [pull('1', { title: 'Fix export' })] }));
  const main = await openGitHub(page);
  const row = main.locator('.gh-row', { has: page.locator('[data-id="acme/api#1"]') });
  await expect(row.locator('.gh-row-folder')).toContainText('Not linked to a folder');
  await expect(row.getByRole('button', { name: 'Clone and link' })).toBeVisible();
  await main.locator('.gh-main[data-id="acme/api#1"]').click();
  const pane = main.getByRole('complementary', { name: 'Fix export' });
  await expect(pane).toContainText('Not linked to a folder');
  await pane.getByRole('button', { name: 'Clone and link' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Clone address')).toHaveValue('https://github.com/acme/api.git');
});

test('a pull request with two linked clones names the folder it uses', async ({ page }) => {
  const folder = { path: '~/code/api-2', missing: false, clones: 2 };
  await stubInbox(
    page,
    inbox({ items: [pull('1', { title: 'Fix export', projectId: PROJECT, folder })] }),
  );
  const main = await openGitHub(page);
  await main.locator('.gh-main[data-id="acme/api#1"]').click();
  await expect(main.getByRole('complementary', { name: 'Fix export' })).toContainText(
    'Uses ~/code/api-2, one of 2 linked folders of this repository.',
  );
});

test('the Ready to merge view shows a missing folder under its row', async ({ page }) => {
  const ready = {
    state: 'ready',
    blockers: [],
    since: new Date().toISOString(),
    checkedHeadSha: 'a1b2c3d4e5f6',
    checkedAt: new Date().toISOString(),
    chatTitle: 'Export fix',
    stackedOn: null,
    followUpItems: 0,
  };
  const item = pull('1', {
    title: 'Fix export',
    mine: true,
    author: 'me',
    group: 'ready_to_merge',
    conversationId: 'chat-1',
    projectId: PROJECT,
    folder: MISSING,
    ready,
  });
  await stubInbox(page, inbox({ items: [item] }));
  const main = await openGitHub(page);
  const views = main.getByRole('navigation', { name: 'Pull request views' });
  await views.getByRole('button', { name: /^Ready to merge/ }).click();
  const list = main.getByRole('list', { name: 'Ready to merge' });
  const row = list.locator('.gh-row', { has: page.locator('[data-id="acme/api#1"]') });
  await expect(row.locator('.gh-row-folder')).toContainText('folder missing');
  await expect(row.getByRole('button', { name: 'Locate…' })).toBeVisible();
});
