import { expect, test, type Page } from '@playwright/test';
import { seedPins } from './command-menu.ts';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';
import { connectTickets, resetTicketFakes } from './ticket-seed.ts';

test.beforeEach(async ({ page }) => {
  await seedPins(page, 'tickets');
  await resetTestDatabase({ onboarded: true });
  await resetTicketFakes();
});

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });

test('the Tickets badge updates live when tickets sync, without opening Tickets', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();
  await expect(page.locator('.rail').getByLabel(/tickets? need/)).toHaveCount(0);

  await connectTickets(page);
  await page.request.get('/api/tickets/inbox');

  await expect(page.locator('.rail').getByLabel('2 tickets need attention')).toBeVisible({
    timeout: 15_000,
  });
  await expect(sidebar(page).getByRole('button', { name: /^Lookout/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the Chats badge updates live when a chat needs approval, without opening Chats', async ({
  page,
}) => {
  await page.goto('/');
  await expect(sidebar(page).getByLabel(/chats? need/)).toHaveCount(0);

  await seedChats([
    {
      title: 'Run the suite',
      run: { status: 'awaiting_approval' },
      approval: { kind: 'execute', title: 'Run tests', command: 'pnpm test' },
    },
  ]);

  await expect(sidebar(page).getByLabel('1 chat needs your input')).toBeVisible({
    timeout: 15_000,
  });
  await expect(sidebar(page).getByRole('button', { name: /^Lookout/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
