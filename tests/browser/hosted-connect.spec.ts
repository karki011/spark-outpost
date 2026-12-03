import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';

const REQUEST = 'a'.repeat(43);
const VIEW = {
  device: 'Maya’s MacBook Pro',
  sparkName: 'Team Spark',
  email: 'maya@example.com',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function openConnectPage(page: Page, answers: string[]) {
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
  await page.route(`**/api/hosted/app/requests/${REQUEST}`, async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: VIEW });
    const body = route.request().postDataJSON() as { answer: string };
    answers.push(body.answer);
    return route.fulfill({ json: { redirect: '/connect-app/done' } });
  });
  await page.goto(`/connect-app/${REQUEST}`);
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
  await expect.poll(() => answers).toEqual(['allow']);
});

test('Cancel sends the cancel answer', async ({ page }) => {
  const answers: string[] = [];
  await openConnectPage(page, answers);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => answers).toEqual(['cancel']);
});
