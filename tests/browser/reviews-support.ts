import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route } from '@playwright/test';
import { animationsSettled } from './settle.ts';

export type Json = Record<string, unknown>;

const HOUR = 3_600_000;
export const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

export const FINDINGS = [
  '[High] src/auth/session.ts:88 The refresh token is written to the log.',
  '[Medium] src/auth/rotate.ts:41 No test covers a rotation that fails halfway.',
  '[Low] docs/auth.md:12 The rotation section still names the old flag.',
].join('\n');

export function pull(id: string, overrides: Json = {}): Json {
  return {
    id: `acme/api#${id}`,
    url: `https://github.com/acme/api/pull/${id}`,
    repo: 'acme/api',
    number: Number(id),
    title: `Pull request ${id}`,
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
    headSha: id.repeat(40).slice(0, 40),
    updatedAt: ago(3),
    createdAt: ago(30),
    headRef: `feature-${id}`,
    baseRef: 'main',
    labels: [],
    assignees: [],
    comments: 0,
    bodyPreview: '',
    additions: 214,
    deletions: 38,
    changedFiles: 7,
    projectId: null,
    conversationId: null,
    ticket: null,
    unseen: false,
    updatedSinceSeen: false,
    review: null,
    ...overrides,
  };
}

export function summary(overrides: Json = {}): Json {
  return {
    state: 'done',
    headSha: '1'.repeat(40),
    stale: false,
    posted: null,
    counts: { critical: 0, high: 1, medium: 1, low: 1 },
    notChecked: 1,
    outcome: 'partial',
    step: null,
    ...overrides,
  };
}

export function step(overrides: Json = {}): Json {
  return {
    stepId: 'read',
    label: 'Read the change',
    state: 'succeeded',
    outcome: 'done',
    notChecked: [],
    refused: [],
    startedAt: ago(0.2),
    finishedAt: ago(0.19),
    ...overrides,
  };
}

export function review(overrides: Json = {}): Json {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    pull: 'acme/api#1',
    headSha: '1'.repeat(40),
    reviewer: { kind: 'spark', id: 'reviewer', name: 'Wren' },
    state: 'done',
    body: FINDINGS,
    error: null,
    requestedAt: ago(0.3),
    startedAt: ago(0.2),
    finishedAt: ago(0.1),
    posted: [],
    costUsd: null,
    tokens: null,
    startedFrom: 'github_page',
    chatId: null,
    steps: [
      step(),
      step({
        stepId: 'security',
        label: 'Security pass',
        outcome: 'partial',
        notChecked: ['The migration was not run against real data.'],
      }),
    ],
    folderNote: null,
    workflowRunId: null,
    fromLink: false,
    ...overrides,
  };
}

export const ITEMS: Json[] = [
  pull('1', { title: 'Rotate refresh tokens', unseen: true, review: summary() }),
  pull('2', { title: 'Add audit log table', author: 'noor' }),
  pull('3', { title: 'Old signer cleanup', group: 'reviewed', author: 'tomas' }),
  pull('4', { title: 'Retry webhooks', mine: true, group: 'ready_to_merge' }),
  pull('5', { title: 'Move billing tokens', mine: true, group: 'waiting' }),
];

export function settings(overrides: Json = {}): Json {
  return {
    reviewer: { kind: 'spark', id: 'reviewer' },
    reviewerName: 'Wren',
    autoReview: true,
    repos: [
      { repo: 'acme/api', on: true, camp: 'api' },
      { repo: 'acme/web', on: false, camp: 'web' },
    ],
    ...overrides,
  };
}

interface Start {
  items?: Json[];
  connected?: boolean;
  settings?: Json;
  reviews?: Record<string, Json[]>;
  linked?: Json[];
  live?: Json;
}

export interface Server {
  settings: Json;
  reviews: Record<string, Json[]>;
  linked: Json[];
  saved: Json[];
  started: Json[];
  stops: string[];
  seen: Json[];
}

const NEW_REVIEW = '00000000-0000-4000-8000-0000000000aa';

export async function stubReviewsPage(page: Page, start: Start = {}): Promise<Server> {
  const server: Server = {
    settings: start.settings ?? settings(),
    reviews: start.reviews ?? {},
    linked: start.linked ?? [],
    saved: [],
    started: [],
    stops: [],
    seen: [],
  };
  let items = start.items ?? ITEMS;
  const inbox = () => ({
    connected: start.connected ?? true,
    login: 'me',
    windowDays: 14,
    fetchedAt: ago(0.01),
    items,
    problems: [],
  });
  const all = () => Object.values(server.reviews).flat();

  const startReview = (body: Json): Json => {
    server.started.push(body);
    const link = typeof body.link === 'string' ? body.link : null;
    const match = link ? /([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(link) : null;
    const id = match ? `${match[1]}#${match[2]}` : String(body.pull);
    const queued = review({
      id: NEW_REVIEW,
      pull: id,
      state: 'queued',
      body: null,
      startedAt: null,
      finishedAt: null,
      steps: [],
      fromLink: link !== null,
    });
    server.reviews[id] = [queued, ...(server.reviews[id] ?? [])];
    if (match) {
      server.linked = [
        {
          id,
          url: `https://github.com/${match[1]}/pull/${match[2]}`,
          repo: match[1],
          number: Number(match[2]),
          title: 'Keyboard focus ring on map pins',
          author: 'noor',
          headSha: 'c'.repeat(40),
          requestedAt: ago(0),
          projectId: null,
          review: summary({ state: 'queued', counts: null, notChecked: 0, outcome: null }),
        },
        ...server.linked,
      ];
    }
    return queued;
  };

  const handle = (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/github\//, '');
    const method = request.method();
    if (path === 'inbox') return route.fulfill({ json: inbox() });
    if (path === 'inbox/seen') {
      const body = request.postDataJSON() as { id: string };
      server.seen.push(body);
      items = items.map((item) =>
        item.id === body.id ? { ...item, unseen: false, updatedSinceSeen: false } : item,
      );
      return route.fulfill({ json: inbox() });
    }
    if (path === 'inbox/details') {
      return route.fulfill({
        json: {
          id: url.searchParams.get('id'),
          body: '',
          bodyCut: false,
          files: [],
          filesTotal: 0,
        },
      });
    }
    if (path === 'review-settings') {
      if (method === 'PUT') {
        const body = request.postDataJSON() as Json;
        server.saved.push(body);
        const known = new Map(
          (server.settings.repos as Json[]).map((entry) => [entry.repo, entry.camp]),
        );
        server.settings = {
          ...server.settings,
          reviewer: body.reviewer,
          reviewerName: body.reviewer ? server.settings.reviewerName : null,
          autoReview: body.autoReview,
          repos: (body.repos as Json[]).map((entry) => ({
            ...entry,
            camp: known.get(entry.repo) ?? null,
          })),
        };
      }
      return route.fulfill({ json: server.settings });
    }
    if (path === 'reviews/linked') return route.fulfill({ json: { pulls: server.linked } });
    if (path === 'reviews' && method === 'POST') {
      return route.fulfill({ status: 201, json: startReview(request.postDataJSON() as Json) });
    }
    if (path === 'reviews') {
      const id = url.searchParams.get('pull') ?? '';
      return route.fulfill({ json: { reviews: server.reviews[id] ?? [] } });
    }
    const live = /^reviews\/([^/]+)\/live$/.exec(path);
    if (live) return route.fulfill({ json: start.live ?? { steps: [], text: '' } });
    const stop = /^reviews\/([^/]+)\/stop$/.exec(path);
    if (stop) {
      const id = stop[1]!;
      server.stops.push(id);
      const stopped = { ...all().find((entry) => entry.id === id)!, state: 'stopped' };
      for (const [key, list] of Object.entries(server.reviews)) {
        server.reviews[key] = list.map((entry) => (entry.id === id ? stopped : entry));
      }
      return route.fulfill({ json: stopped });
    }
    return route.fallback();
  };
  await page.route(/\/api\/github\/(inbox|review-settings|reviews)(\/[^?]*)?(\?.*)?$/, handle);
  return server;
}

export async function openReviews(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spark-outpost.view', 'github'));
  await page.goto('/');
  const main = page.getByRole('main', { name: 'Reviews' });
  await expect(main.getByRole('heading', { level: 1, name: 'Reviews' })).toBeVisible();
  return main;
}

export const rowOf = (page: Page, title: string) =>
  page
    .getByRole('main', { name: 'Reviews' })
    .locator('.rv-row[data-id]')
    .filter({ hasText: title });

export async function expectAxeClean(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await animationsSettled(page);
    const audit = await new AxeBuilder({ page }).include('.rv').analyze();
    expect({ colorScheme, violations: audit.violations }).toEqual({ colorScheme, violations: [] });
  }
}
