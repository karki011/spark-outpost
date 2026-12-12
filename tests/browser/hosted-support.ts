import type { Page } from '@playwright/test';
import {
  matchesRoute,
  routePattern,
  routeSegments,
} from '../../apps/server/src/api/route-match.ts';
import { COOKIE_ONLY_ROUTES, SIGNED_IN_ROUTES } from '../../apps/server/src/hosted/access.ts';

const SIGNED_IN = [...SIGNED_IN_ROUTES, ...COOKIE_ONLY_ROUTES].map(routePattern);
export const ME = {
  email: 'member@example.com',
  name: 'Test Member',
  role: 'member',
  sparkName: 'Team Spark',
};

export function allowed(request: string): boolean {
  const [method, path] = request.split(' ') as [string, string];
  return SIGNED_IN.some((pattern) => matchesRoute(pattern, method, routeSegments(path)));
}

export async function markPageHosted(page: Page) {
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

export async function openAsHosted(page: Page, me: object = ME): Promise<string[]> {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) requests.push(`${request.method()} ${url.pathname}`);
  });
  await markPageHosted(page);
  await page.route('**/api/hosted/me', (route) => route.fulfill({ json: me }));
  await page.route('**/api/hosted/sign-out', (route) => route.fulfill({ status: 204 }));
  await page.goto('/');
  return requests;
}
