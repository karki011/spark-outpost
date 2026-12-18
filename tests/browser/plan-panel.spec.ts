import { expect, test, type Page } from '@playwright/test';
import { workPanel } from './permissions-kit.ts';
import {
  card,
  chatRepo,
  type ChatRepo,
  projectChat,
  resetWithAgents,
  send,
} from './project-chat-kit.ts';

let repo: ChatRepo;

test.beforeEach(async ({ page }) => {
  await resetWithAgents();
  repo = chatRepo();
  await page.setViewportSize({ width: 1400, height: 900 });
});

test.afterEach(() => repo.remove());

const planTab = (page: Page) => workPanel(page).getByRole('button', { name: 'Plan', exact: true });
const readyLine = (page: Page) => card(page, /^Plan ready/);
const panelWidth = async (page: Page) =>
  Math.round((await workPanel(page).boundingBox())?.width ?? 0);

test('with Reduce Motion the Work panel changes width for the plan at once', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1600, height: 900 });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => panelWidth(page)).toBe(640);
  await workPanel(page).getByRole('tab', { name: 'Resources' }).click();
  expect(await panelWidth(page)).toBe(432);
  await planTab(page).click();
  expect(await panelWidth(page)).toBe(640);
});

test('choosing the Plan tab in the overlay Work panel keeps focus on the tab', async ({ page }) => {
  test.setTimeout(120_000);
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 1000, height: 800 });
  await readyLine(page).getByRole('button', { name: 'Review' }).click();
  const links = workPanel(page).getByRole('tab', { name: 'Resources' });
  await links.click();
  await expect(links).toBeFocused();
  await planTab(page).click();
  await expect(planTab(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(planTab(page)).toBeFocused();
});

test('the Spark autonomy row in the rail leaves the Plan tab and focuses the setting', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 2000, height: 1100 });
  await projectChat(page, repo, 'Ask before edits');
  await send(page, 'Add CSV export #planmode #longplan #build');
  await expect(readyLine(page)).toBeVisible({ timeout: 30_000 });
  await readyLine(page).getByRole('button', { name: 'Review' }).click();
  await expect(planTab(page)).toHaveAttribute('aria-pressed', 'true');
  await workPanel(page).getByRole('button', { name: 'Hide work panel' }).click();
  await page
    .getByRole('region', { name: 'Chat context' })
    .getByRole('button', { name: /^Spark autonomy: / })
    .click();
  await expect(workPanel(page).getByRole('tab', { name: 'Resources' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(workPanel(page).getByRole('radio', { checked: true })).toBeFocused();
});
