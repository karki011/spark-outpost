import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { resetTestDatabase } from './database.ts';

const REQUEST = 'a'.repeat(43);
const VIEW = {
  device: 'Maya’s MacBook Pro',
  sparkName: 'Team Spark',
  email: 'maya@example.com',
  account: 'user-maya',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openConnectPageWith(page: Page, answer: (route: Route) => Promise<void>) {
  await page.route(
    (url) => url.pathname.startsWith('/connect-app/'),
    async (route) => {
      const response = await route.fetch({ url: new URL('/', route.request().url()).toString() });
      const body = (await response.text()).replace(
        '<head>',
        '<head><meta name="spark-deployment" content="hosted" />',
      );
      await route.fulfill({ response, body });
    },
  );
  await page.route(`**/api/hosted/app/requests/${REQUEST}`, answer);
  await page.goto(`/connect-app/${REQUEST}`);
}

async function openConnectPage(page: Page, answers: string[]) {
  await openConnectPageWith(page, async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: VIEW });
    const body = route.request().postDataJSON() as { answer: string; account: string };
    answers.push(`${body.answer}:${body.account}`);
    return route.fulfill({ json: { redirect: '/connect-app/done' } });
  });
}

test('the confirmation page names the computer and the account, and Allow answers once', async ({
  page,
}) => {
  const answers: string[] = [];
  await openConnectPage(page, answers);
  await expect(
    page.getByRole('heading', {
      name: 'Let Spark Outpost on Maya’s MacBook Pro use your account on Team Spark?',
    }),
  ).toBeVisible();
  await expect(page.getByText('It will act as maya@example.com')).toBeVisible();
  const scan = await new AxeBuilder({ page }).analyze();
  expect(scan.violations).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Allow' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => answers).toEqual(['allow:user-maya']);
});

test('Cancel sends the cancel answer', async ({ page }) => {
  const answers: string[] = [];
  await openConnectPage(page, answers);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => answers).toEqual(['cancel:user-maya']);
});

test('a request that fails to load offers Try again; only a gone one has ended', async ({
  page,
}) => {
  let failures = 1;
  await openConnectPageWith(page, async (route) => {
    if (failures-- > 0) return route.fulfill({ status: 500, json: { error: 'Boom.' } });
    return route.fulfill({ json: VIEW });
  });
  await expect(page.getByRole('heading', { name: 'Couldn’t load this request' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Allow' })).toBeVisible();
});

test('a gone request has ended, and a signed-out one signs in back to it', async ({ page }) => {
  await openConnectPageWith(page, (route) =>
    route.fulfill({ status: 404, json: { error: 'This request has expired.' } }),
  );
  await expect(page.getByRole('heading', { name: 'This request has ended' })).toBeVisible();
  await page.unroute(`**/api/hosted/app/requests/${REQUEST}`);
  await page.route(`**/api/hosted/app/requests/${REQUEST}`, (route) =>
    route.fulfill({ status: 401, json: { error: 'Sign in first.' } }),
  );
  await page.route('**/api/hosted/sign-in*', (route) => route.fulfill({ body: 'signing in' }));
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/api/hosted/sign-in\\?request=${REQUEST}$`));
});

test('Allow from a page whose account changed asks to reload and grants nothing', async ({
  page,
}) => {
  await openConnectPageWith(page, async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: VIEW });
    return route.fulfill({
      status: 409,
      json: { error: 'You’re signed in to a different account now. Reload this page.' },
    });
  });
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByRole('alert')).toContainText('different account');
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/connect-app/${REQUEST}$`));
});
