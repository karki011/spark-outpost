import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { animationsSettled } from './settle.ts';

export type Json = Record<string, unknown>;

export const PULL = 'acme/api#1';
export const HEAD = '1'.repeat(40);
export const SHOTS = process.env.SPARK_DESIGN_SHOTS === '1';

export const PROSE =
  'Looks careful overall. The retry loop backs off as expected, and the new test covers the timeout path. One question: should the last attempt log at warn rather than info?';

export const DETAILED = [
  '## Summary',
  '',
  'Two small issues, nothing blocking.',
  '',
  '- `retry.ts` retries a 4xx response; only 5xx and timeouts should retry.',
  '- The changelog line is missing.',
  '',
  '<details>',
  '<summary>Files reviewed (3)</summary>',
  '',
  '| File | Note |',
  '| --- | --- |',
  '| src/retry.ts | Retries 4xx |',
  '| src/retry.test.ts | Good coverage |',
  '',
  '```ts',
  'const delays = [250, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 512000]; // backoff for every attempt including the final one',
  '```',
  '',
  '</details>',
  '',
  'See https://github.com/acme/api/blob/main/docs/architecture/webhooks/retry-and-backoff-policy-for-outbound-deliveries.md for the policy.',
].join('\n');

export function pull(id: string, overrides: Json = {}): Json {
  return {
    id: `acme/api#${id}`,
    url: `https://github.com/acme/api/pull/${id}`,
    repo: 'acme/api',
    number: Number(id),
    title: `Retry webhook deliveries ${id}`,
    author: 'sam-kim',
    authorIsBot: false,
    mine: false,
    group: 'review_requested',
    draft: false,
    checks: 'passing',
    failingChecks: 0,
    conflict: false,
    behind: false,
    openThreads: null,
    changesRequested: false,
    approvedBy: [],
    waitingOn: [],
    headSha: id.repeat(40),
    updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    additions: 12,
    deletions: 3,
    createdAt: new Date(Date.now() - 7_200_000).toISOString(),
    headRef: 'feature',
    baseRef: 'main',
    labels: [],
    assignees: [],
    comments: 0,
    bodyPreview: '',
    changedFiles: 2,
    projectId: null,
    conversationId: null,
    ticket: null,
    unseen: false,
    updatedSinceSeen: false,
    review: null,
    ...overrides,
  };
}

export function review(overrides: Json = {}): Json {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    pull: PULL,
    headSha: HEAD,
    reviewer: { kind: 'spark', id: 'reviewer', name: 'PR Reviewer' },
    state: 'done',
    body: PROSE,
    error: null,
    requestedAt: new Date(Date.now() - 600_000).toISOString(),
    startedAt: new Date(Date.now() - 590_000).toISOString(),
    finishedAt: new Date(Date.now() - 500_000).toISOString(),
    posted: [],
    costUsd: null,
    tokens: null,
    ...overrides,
  };
}

export interface Server {
  reviews: Json[];
  posts: Json[];
  stops: string[];
  listed: string[];
}

export async function stubReviews(
  page: Page,
  start: { reviews?: Json[]; reviewer?: boolean; summary?: Json | null } = {},
): Promise<Server> {
  const server: Server = { reviews: start.reviews ?? [], posts: [], stops: [], listed: [] };
  const inbox = {
    connected: true,
    login: 'me',
    windowDays: 14,
    fetchedAt: new Date().toISOString(),
    items: [pull('1', { review: start.summary ?? null }), pull('2')],
    problems: [],
  };
  await page.route(/\/api\/github\/inbox(\?.*)?$/, (route) => route.fulfill({ json: inbox }));
  await page.route('**/api/github/review-settings', (route) =>
    route.fulfill({
      json: {
        reviewer: start.reviewer === false ? null : { kind: 'spark', id: 'reviewer' },
        reviewerName: start.reviewer === false ? null : 'PR Reviewer',
        defaultLevel: start.reviewer === false ? 'off' : 'comment',
        repos: [],
      },
    }),
  );
  await page.route(/\/api\/github\/reviews(\?.*)?$/, (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      server.posts.push(request.postDataJSON() as Json);
      const queued = review({
        id: '00000000-0000-4000-8000-000000000002',
        state: 'queued',
        body: null,
        requestedAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
      });
      server.reviews = [queued, ...server.reviews];
      return route.fulfill({ status: 201, json: queued });
    }
    server.listed.push(new URL(request.url()).searchParams.get('pull') ?? '');
    return route.fulfill({ json: { reviews: server.reviews } });
  });
  await page.route('**/api/github/inbox/details?*', (route) =>
    route.fulfill({
      json: {
        id: new URL(route.request().url()).searchParams.get('id'),
        body: '',
        bodyCut: false,
        files: [],
        filesTotal: 0,
      },
    }),
  );
  await page.route(/\/api\/github\/reviews\/[^/]+\/stop$/, (route) => {
    const id = route.request().url().split('/').at(-2)!;
    server.stops.push(id);
    const stopped = { ...server.reviews.find((entry) => entry.id === id)!, state: 'stopped' };
    server.reviews = server.reviews.map((entry) => (entry.id === id ? stopped : entry));
    return route.fulfill({ json: stopped });
  });
  return server;
}

export const firstRowStatus = (main: Locator) =>
  main
    .locator('.gh-row:not(.fold)')
    .first()
    .locator('.gh-calm-word, .gh-signal')
    .filter({ hasText: /^Review/ });

export async function openPane(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'GitHub' });
  await main.locator('.gh-main[data-id]').first().click();
  const pane = main.getByRole('complementary', { name: 'Retry webhook deliveries 1' });
  await expect(pane).toBeVisible();
  await expect(pane.locator('.gh-sec .skel')).toHaveCount(0);
  return { main, pane, block: pane.getByRole('region', { name: 'Review' }) };
}

export async function expectAxeClean(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await animationsSettled(page);
    const audit = await new AxeBuilder({ page }).include('.gh').analyze();
    expect({ colorScheme, violations: audit.violations }).toEqual({ colorScheme, violations: [] });
  }
}
