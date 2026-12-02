import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import {
  connectTickets,
  openTickets,
  resetTicketFakes,
  seedTicketHierarchy,
} from './ticket-seed.ts';

const main = (page: Page) => page.getByRole('main', { name: 'Tickets' });
const row = (page: Page, key: string) => main(page).locator(`li[data-ticket$=":${key}"]`);
const detailOf = (page: Page, key: string) =>
  page.getByRole('complementary', { name: `${key} details` });

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
  await resetTicketFakes();
  await seedTicketHierarchy();
});

test('a ticket shows the tickets above it as a tree and opens any of them in the pane', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await connectTickets(page, ['jira']);
  await openTickets(page);
  await expect(row(page, 'API-77')).toBeVisible({ timeout: 15_000 });

  await row(page, 'API-77').locator('.ir-main').click();
  const detail = detailOf(page, 'API-77');
  const crumbs = detail.getByRole('navigation', { name: 'Parents' }).getByRole('button');
  await expect(crumbs).toHaveText([
    /Epic\s*API-60\s*Public API v2/,
    /Story\s*API-70\s*Rate limiting for every endpoint/,
  ]);

  const tree = detail.getByRole('region', { name: 'Hierarchy' });
  await expect(tree.locator('.tk-tree-row .tk-key')).toHaveText(['API-60', 'API-70', 'API-77']);
  await expect(tree.locator('[aria-current="true"]')).toContainText('API-77');
  await expect(tree.getByRole('button', { name: '1 more under API-60' })).toBeVisible();
  await tree.getByRole('button', { name: '2 more under API-70' }).click();
  await expect(tree.locator('.tk-tree-row .tk-key')).toHaveText([
    'API-60',
    'API-70',
    'API-77',
    'API-79',
    'API-72',
  ]);

  await tree.getByRole('button', { name: /^Epic API-60 Public API v2/ }).click();
  const epic = detailOf(page, 'API-60');
  await expect(epic.getByRole('heading', { name: 'Public API v2' })).toBeVisible();
  const epicTree = epic.getByRole('region', { name: 'Hierarchy' });
  await expect(epicTree.locator('.tk-tree-row .tk-key')).toHaveText(['API-60', 'API-61', 'API-70']);
  await expect(epic.getByRole('navigation', { name: 'Parents' })).toHaveCount(0);

  await epic.getByRole('button', { name: 'Back to API-77' }).click();
  await expect(detailOf(page, 'API-77')).toBeVisible();
  await expect(detailOf(page, 'API-77').getByRole('button', { name: /^Back to/ })).toHaveCount(0);
});

test('your tickets that share a parent sit under it in the inbox', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await connectTickets(page, ['jira']);
  await openTickets(page);
  const review = main(page).getByRole('region', { name: 'In review / PR open' });
  await expect(review.locator('li[data-ticket$=":API-77"]')).toBeVisible({ timeout: 15_000 });

  const keys = review.locator(':scope li > .ir-main .tk-key, :scope .tk-prow .tk-key');
  await expect(keys).toHaveText(['API-70', 'API-79', 'API-77']);
  await expect(review.locator('li.kid')).toHaveCount(2);
  await expect(review.locator('li.kid .tk-parent')).toHaveCount(0);
  await expect(
    review.getByRole('button', { name: /^Hide your tickets under API-70/ }),
  ).toHaveAttribute('aria-expanded', 'true');

  await review
    .getByRole('button', { name: 'Open API-70 Rate limiting for every endpoint' })
    .click();
  await expect(detailOf(page, 'API-70')).toBeVisible();
  await expect(review.locator('.tk-prow-count')).toHaveText('1 of 3 done');

  await review.getByRole('button', { name: /^Hide your tickets under API-70/ }).click();
  await expect(review.locator('li.kid')).toHaveCount(0);
  await expect(
    review.getByRole('button', { name: /^Show your tickets under API-70/ }),
  ).toBeVisible();
});
