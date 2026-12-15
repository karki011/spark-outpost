import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { openChats } from './navigation.ts';
import { seedPull, type SeedPullState } from './sidebar-seed.ts';

export const SHOTS = 'test-results/sidebar-cards';

export async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include('nav.side')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const found = results.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${violation.id}: ${node.target.join(' ')} (${node.any[0]?.message ?? ''})`,
    ),
  );
  expect(found).toEqual([]);
}

export async function expectInsideCard(block: Locator, parts: readonly Locator[]): Promise<void> {
  const edge = (await block.boundingBox())!;
  for (const part of parts) {
    await expect(part).toBeVisible();
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(edge.x);
    expect(box.y).toBeGreaterThanOrEqual(edge.y);
    expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(edge.y + edge.height + 0.5);
  }
}

export const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
export const card = (page: Page, name: string) =>
  sidebar(page).locator('.pblock[data-project]', { hasText: name });
export const threadRows = (page: Page, name: string) => card(page, name).locator('.rows > li.row');
export const rowButton = (page: Page, title: string) =>
  sidebar(page)
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${title}`) }));
export const heading = (page: Page) =>
  page.locator('header.chat-head').getByRole('heading', { level: 1 });
export const markOf = (row: Locator) => row.locator('.status-mark, .sub-status').first();
export const markX = async (row: Locator) => (await row.locator('.rt').first().boundingBox())!.x;

export const PULLS: readonly [string, SeedPullState, string, string][] = [
  ['Payments API v2', 'open', 'Pull request open', '--success'],
  ['Old runbook', 'draft', 'Draft pull request', '--faint'],
  ['Model card retirement', 'merged', 'Pull request merged', '--merged'],
  ['Billing migration', 'closed', 'Pull request closed', '--danger'],
];

export async function seedPulls(page: Page): Promise<void> {
  for (const [index, [title, state]] of PULLS.entries()) {
    if (state !== 'open') await seedPull(title, state, 500 + index);
  }
  await page.reload();
  await openChats(page);
}

export async function inBothThemes(page: Page, name: string, check: boolean): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(500);
    if (check) await expectAccessible(page);
    await page.screenshot({ path: `${SHOTS}/${name}-${colorScheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
}
