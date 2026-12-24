import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openTestDb } from './database.ts';
import { demoRepo, DEMO_PROJECT, seedDemo, useSystemTheme, type DemoRepo } from './docs-seed.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';
import { firstTurn, linkPieces, seedStartedLine, type Piece } from './threads-seed.ts';

const IMAGE = path.resolve('apps/site/public/app.png');
const PHONE_IMAGE = path.resolve('apps/site/public/app-phone.png');
const JOB = 'Stop duplicate orders';
const REPLY =
  '**Checkout UI** is done: the button ignores a second press, and its pull request is open.\n\n**Orders API** wants to run a migration and needs your answer.\n\n**Regression tests** start once Orders API reports.';
const PIECES: Piece[] = [
  {
    title: 'Orders API',
    run: { status: 'awaiting_approval', provider: 'claude' },
    approval: { kind: 'execute', title: 'pnpm db:migrate', command: 'pnpm db:migrate' },
    startedWith: { provider: 'claude' },
    branch: 'spark/orders-api',
  },
  {
    title: 'Checkout UI',
    run: { status: 'succeeded', provider: 'codex' },
    startedWith: { provider: 'codex', model: 'default' },
    pullRequest: 412,
    branch: 'spark/checkout-ui',
  },
  { title: 'Regression tests', started: false, startsAfter: ['Orders API'] },
];

test.skip(!process.env.SPARK_DOCS_SHOTS, 'Run pnpm docs:screenshots to write the website images.');
test.use({ deviceScaleFactor: 2 });

let repo: DemoRepo;

test.beforeEach(() => {
  repo = demoRepo();
});

test.afterEach(() => repo.remove());

async function seedReply(conversationId: string, runId: string): Promise<void> {
  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO messages (id, conversation_id, role, content, run_id)
       VALUES ($1, $2, 'assistant', $3, $4)`,
      [randomUUID(), conversationId, REPLY, runId],
    );
  } finally {
    await db.end();
  }
}

test('Website screenshots', async ({ page }) => {
  test.setTimeout(120_000);
  await useSystemTheme(page);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedDemo(page, repo);
  const projects = (await (await page.request.get('/api/projects')).json()) as {
    id: string;
    name: string;
  }[];
  const projectId = projects.find((project) => project.name === DEMO_PROJECT)!.id;
  const [job, ...ids] = await seedChats([
    {
      title: JOB,
      message: 'ACME-248: retrying checkout creates two orders. Split it up and fix it.',
      projectIds: [projectId],
      run: { status: 'succeeded', provider: 'claude' },
    },
    ...PIECES.map((piece) => ({ ...piece, projectIds: [projectId] })),
  ]);
  const pieces = PIECES.map((piece, index) => ({ ...piece, id: ids[index]! }));
  await linkPieces(job!, JOB, pieces, { projectId, folder: repo.root });
  const { runId } = await firstTurn(job!);
  await seedStartedLine(
    runId,
    pieces.map(({ id, title, started = true }) => ({ id, title, held: !started })),
  );
  await seedReply(job!, runId);
  await openChats(page);
  await page
    .getByRole('navigation', { name: 'Camps' })
    .getByRole('button', { name: new RegExp(`^${JOB}`) })
    .first()
    .click();
  await expect(page.getByText('needs your answer')).toBeVisible();
  await page.getByRole('button', { name: /3 threads/ }).click();
  await page.mouse.move(900, 700);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: IMAGE, animations: 'disabled' });
  await page.setViewportSize({ width: 430, height: 860 });
  await expect(page.getByText('needs your answer')).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: PHONE_IMAGE, animations: 'disabled' });
});
