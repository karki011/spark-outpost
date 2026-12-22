import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { expectNoSidewaysScroll, PHONE } from './responsive-kit.ts';
import { seedChats } from './sidebar-seed.ts';
import {
  firstTurn,
  linkPieces,
  seedAgentSettled,
  seedChatTurn,
  seedStartedLine,
  type Piece,
} from './threads-seed.ts';

const PROJECT = 'storefront';
const PARENT = 'Orders refactor';
const API = 'Orders API';
const DOCS = 'Orders docs';
const REFUND = 'Refund flow query';
const SKINS = ['apricot', 'graphite'];

const PIECES: readonly Piece[] = [
  { title: API, run: { status: 'succeeded' }, pullRequest: 812, branch: 'spark/orders-api' },
  { title: DOCS, run: { status: 'running' }, branch: 'spark/orders-docs' },
  { title: REFUND, run: { status: 'succeeded' }, pullRequest: 815, branch: 'spark/refund' },
];

let base = '';
let parent = { id: '', title: PARENT, runId: '' };
let threads: { id: string; title: string }[] = [];

test.beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-reply-line-')));
});

test.afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1500, height: 950 });
  await openChats(page);
  const folder = path.join(mkdtempSync(path.join(base, 'p-')), PROJECT);
  mkdirSync(folder);
  const created = await page.request.post('/api/projects', { data: { rootPath: folder } });
  expect(created.ok()).toBe(true);
  const { id: projectId } = (await created.json()) as { id: string };
  const inProject = { projectIds: [projectId] };
  const [parentId, ...ids] = await seedChats([
    { title: PARENT, ...inProject, run: { status: 'succeeded' } },
    ...PIECES.map((piece) => ({ ...piece, ...inProject })),
  ]);
  if (!parentId) throw new Error('The chats were not seeded.');
  threads = PIECES.map((piece, index) => ({ id: ids[index]!, title: piece.title }));
  await linkPieces(
    parentId,
    PARENT,
    PIECES.map((piece, index) => ({ ...piece, id: ids[index]! })),
    { projectId, folder },
  );
  const first = await firstTurn(parentId);
  parent = { id: parentId, title: PARENT, runId: first.runId };
  const later = await seedChatTurn(parentId, 'Does the refund flow too?', 'Yes, in a thread.');
  const start = (from: number, to?: number) =>
    threads.slice(from, to).map((thread) => ({ ...thread, held: false }));
  await seedStartedLine(first.runId, start(0, 2));
  await seedStartedLine(later.runId, start(2));
});

const conversation = (page: Page) => page.getByRole('main');
const beside = (page: Page) => page.getByRole('region', { name: /^Right chat: / });
const pair = (page: Page) => conversation(page).getByRole('button', { name: /^2 threads/ });
const single = (page: Page) => conversation(page).getByRole('button', { name: /^1 thread\b/ });
const list = (page: Page) => conversation(page).getByRole('list', { name: 'Threads started here' });

async function openParent(page: Page) {
  await openChats(page);
  if (page.viewportSize()!.width <= PHONE.width) {
    await page.getByRole('button', { name: /^(Show|Open) sidebar/ }).click();
  }
  await page
    .getByRole('navigation', { name: 'Camps' })
    .locator('.row-open')
    .and(page.getByRole('button', { name: new RegExp(`^${PARENT}`) }))
    .click();
  await expect(pair(page)).toBeVisible();
}

test('each turn keeps its own reply line, which unfolds by keyboard and opens a thread beside', async ({
  page,
}) => {
  await openParent(page);
  await expect(pair(page)).toContainText('2 threads 1 working · 1 ready');
  await expect(single(page)).toContainText(`${REFUND} · Ready for review · PR #815`);
  await pair(page).focus();
  await page.keyboard.press('Enter');
  await expect(pair(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(list(page).getByRole('listitem').locator('.trl-title')).toHaveText([DOCS, API]);
  await expect(list(page).getByRole('link', { name: /^PR #812/ })).toHaveAttribute(
    'href',
    'https://github.com/acme/shop/pull/812',
  );
  for (const skin of SKINS) {
    await page.evaluate((value) => {
      document.documentElement.dataset.skin = value;
    }, skin);
    await page.waitForTimeout(400);
    const results = await new AxeBuilder({ page })
      .include('main')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  }
  const docs = list(page).getByRole('button', { name: new RegExp(`^${DOCS}`) });
  await docs.focus();
  await page.keyboard.press('Enter');
  await expect(beside(page).locator('.chat-head')).toContainText(DOCS);
  await expect(docs).toHaveAttribute('aria-current', 'true');
  await pair(page).click();
  await expect(list(page)).toHaveCount(0);
});

test('settling a thread from its row leaves the live counts, also after opening the chat again', async ({
  page,
}) => {
  await openParent(page);
  await pair(page).click();
  await list(page)
    .getByRole('button', { name: `Settle: ${API}` })
    .click();
  await expect(list(page).getByRole('button', { name: `Reopen: ${API}` })).toBeVisible();
  await expect(pair(page)).toHaveText('2 threads 1 working');
  await openParent(page);
  await expect(pair(page)).toHaveText('2 threads 1 working');
  await pair(page).click();
  await list(page)
    .getByRole('button', { name: `Reopen: ${API}` })
    .click();
  await expect(pair(page)).toHaveText('2 threads 1 working · 1 ready');
});

test('a thread the agent settled reads as one quiet line until Undo', async ({ page }) => {
  await seedAgentSettled(parent, threads[2]!, 'PR merged');
  await openParent(page);
  const line = conversation(page).getByRole('group', {
    name: `Settled by this chat’s agent · ${REFUND} · PR merged`,
  });
  await expect(line).toBeVisible();
  await expect(single(page)).toContainText(`${REFUND} · Done`);
  await line.getByRole('button', { name: `Undo: reopen ${REFUND}` }).click();
  await expect(line.getByRole('button')).toHaveCount(0);
  await expect(line).toBeVisible();
  await expect(single(page)).toContainText(`${REFUND} · Ready for review`);
});

test('on a phone the reply line fits and a thread opens full screen', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openParent(page);
  await pair(page).click();
  await expectNoSidewaysScroll(page);
  await list(page)
    .getByRole('button', { name: new RegExp(`^${DOCS}`) })
    .click();
  await expect(conversation(page).locator('.chat-head')).toContainText(DOCS);
  await expect(beside(page)).toHaveCount(0);
});
