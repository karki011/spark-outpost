import { expect, test, type Page } from '@playwright/test';
import {
  matchesRoute,
  routePattern,
  routeSegments,
} from '../../apps/server/src/api/route-match.ts';
import { SIGNED_IN_ROUTES } from '../../apps/server/src/hosted/access.ts';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';

const SIGNED_IN = SIGNED_IN_ROUTES.map(routePattern);
const ME = { email: 'member@example.com', name: 'Test Member', role: 'member' };

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

function allowed(request: string): boolean {
  const [method, path] = request.split(' ') as [string, string];
  return SIGNED_IN.some((pattern) => matchesRoute(pattern, method, routeSegments(path)));
}

async function markPageHosted(page: Page) {
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        '<head>',
        '<head><meta name="spark-deployment" content="hosted" />',
      );
      await route.fulfill({ response, body });
    },
  );
}

async function openAsHosted(page: Page): Promise<string[]> {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) requests.push(`${request.method()} ${url.pathname}`);
  });
  await markPageHosted(page);
  await page.route('**/api/hosted/me', (route) => route.fulfill({ json: ME }));
  await page.route('**/api/hosted/sign-out', (route) => route.fulfill({ status: 204 }));
  await page.goto('/');
  return requests;
}

test('a hosted Spark shows only Spark Run and asks only for its routes @packaged', async ({
  page,
}) => {
  await seedChats([
    { title: 'Fix login redirect', run: { status: 'running' } },
    { title: 'Migrate billing tables', run: { status: 'failed', error: 'Tests failed' } },
  ]);
  const requests = await openAsHosted(page);
  const main = page.getByRole('main', { name: 'Spark Run' });
  await expect(main.getByText('Fix login redirect')).toBeVisible();
  await expect(page.getByText('Test Member')).toBeVisible();
  await expect(page.getByText('member@example.com')).toBeVisible();

  const list = main.getByRole('list', { name: 'Runs, newest first' });
  await list
    .getByRole('button', { name: /Fix login redirect/ })
    .first()
    .click();
  const panel = main.getByRole('complementary', { name: 'Fix login redirect' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Open chat' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Track as work item' }).click();
  await expect(panel.getByText('Tracked work')).toBeVisible();

  await main.getByRole('radio', { name: 'Board' }).click();
  await expect(main.getByRole('region', { name: 'Board' })).toBeVisible();
  await expect(main.locator('.sr-board').getByText('Migrate billing tables')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You’re signed out' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/api/hosted/sign-in',
  );

  expect(requests.length).toBeGreaterThan(3);
  expect(requests.filter((request) => !allowed(request))).toEqual([]);
});

test('a hosted Spark sends a signed-out person to sign in', async ({ page }) => {
  await page.route('**/api/hosted/sign-in', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'sign-in page' }),
  );
  await page.route('**/api/hosted/me', (route) =>
    route.fulfill({ status: 401, json: { error: 'Sign in first.' } }),
  );
  await markPageHosted(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/api\/hosted\/sign-in$/);
});
