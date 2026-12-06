import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { chatRepo, type ChatRepo } from './project-chat-kit.ts';
import { resetTestDatabase } from './database.ts';
import { EDIT_AFTER, EDIT_BEFORE, REWRITE_AFTER, REWRITE_BEFORE } from './diff-fixtures.ts';
import { editedChat } from './edited-chat.ts';

test.use({ trace: 'off' });

const PRODUCTION = Boolean(process.env.SPARK_WEB_BUILD);
const BUSY_MACHINE = (os.loadavg()[0] ?? 0) > os.cpus().length * 2;
const LONG_TASK_MS = PRODUCTION && !BUSY_MACHINE ? 100 : 250;
const FILES = 5000;
const BIG_LINES = 20_000;
const SHOTS = 'test-results/diff-drawer';

let repo: ChatRepo;

test.beforeEach(async () => {
  repo = chatRepo();
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
});

test.afterEach(() => repo.remove());

function writeChangeSet(root: string) {
  for (let index = 0; index < FILES; index++) {
    const folder = path.join(root, 'src', `area${index % 50}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, `file${index}.ts`),
      `export const value${index} = ${index};\nexport const label${index} = 'file ${index}';\n`,
    );
  }
  const big = Array.from(
    { length: BIG_LINES },
    (_, index) => `export const row${index} = compute(${index}, 'row ${index} of the table');`,
  );
  mkdirSync(path.join(root, 'src', 'huge'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'huge', 'table.ts'), `${big.join('\n')}\n`);
}

interface Perf {
  long: number[];
}

async function watchLongTasks(page: Page) {
  await page.evaluate(() => {
    const record: Perf = { long: [] };
    (window as unknown as { diffPerf: Perf }).diffPerf = record;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) record.long.push(Math.round(entry.duration));
    }).observe({ type: 'longtask' });
  });
}

async function longTasks(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as { diffPerf: Perf }).diffPerf.long);
}

async function scrollThrough(page: Page, selector: string, steps: number) {
  await page.evaluate(
    async ({ selector, steps }) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`Nothing matches ${selector}`);
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const end = () => element.scrollHeight - element.clientHeight;
      for (let step = 1; step <= steps; step++) {
        element.scrollTop = (end() * step) / steps;
        await frame();
        await frame();
      }
      for (let step = steps - 1; step >= 0; step--) {
        element.scrollTop = (end() * step) / steps;
        await frame();
        await frame();
      }
    },
    { selector, steps },
  );
}

async function nodeCount(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll('*').length);
}

test('a 5,000 file change set with a 20,000 line file opens and scrolls without long tasks', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await editedChat(page, repo.root);
  writeChangeSet(repo.work());
  await page.reload();
  const chip = page.getByRole('button', { name: /lines added, \d+ removed in 5,002 files$/ });
  await expect(chip).toBeVisible({ timeout: 180_000 });
  await expect(chip).toHaveAccessibleName('30,001 lines added, 0 removed in 5,002 files');
  const drawer = page.getByRole('dialog', { name: /^Changes · 5,002 files$/ });
  const tree = drawer.getByRole('tree', { name: 'Changed files' });
  const loadedRow = tree.locator('.dd-row.dd-file:not([aria-busy])').first();
  if (!PRODUCTION) {
    await chip.click();
    await expect(loadedRow).toBeVisible({ timeout: 90_000 });
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  }
  const baseline = await nodeCount(page);
  await watchLongTasks(page);
  const phases: Record<string, number[]> = {};
  let seen = 0;
  const phase = async (name: string) => {
    const all = await longTasks(page);
    phases[name] = all.slice(seen);
    seen = all.length;
  };
  const shoot = async (name: string) => {
    await phase(`before ${name}`);
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    await phase(`screenshot ${name}`);
  };

  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let index = 0; index < 600; index++) await frame();
  });
  await phase('idle chat for 600 frames');
  const opened = Date.now();
  await chip.click();
  await expect(loadedRow).toBeVisible({ timeout: 30_000 });
  const openMs = Date.now() - opened;
  await expect(tree).toBeFocused();
  await shoot('drawer-open');

  await scrollThrough(page, '.dd-tree-scroll', 40);
  await phase('scroll file list');
  expect(await tree.locator('.dd-row').count()).toBeLessThan(80);

  await drawer.getByRole('searchbox', { name: 'Filter files' }).fill('huge/table');
  await tree.getByRole('treeitem', { name: /table\.ts/ }).click();
  await expect(drawer).toContainText('Large file · 1.2 MB · diff hidden');
  await phase('filter and select');
  await drawer.getByRole('button', { name: 'Show diff' }).click();
  await expect(drawer.getByRole('status')).toContainText(
    'Showing the first 2,000 lines of 20,000 lines.',
    { timeout: 30_000 },
  );
  await expect(drawer.locator('.cm-content')).toContainText('row0 = compute(0', {
    timeout: 30_000,
  });
  await phase('show first 2,000 lines');
  await scrollThrough(page, '.dd-code .cm-scroller', 30);
  await phase('scroll first 2,000 lines');
  await shoot('drawer-big-file');

  await drawer.getByRole('button', { name: 'Load full file' }).click();
  await expect(drawer.getByRole('button', { name: 'Load full file' })).toHaveCount(0, {
    timeout: 30_000,
  });
  await phase('load full file');
  await scrollThrough(page, '.dd-code .cm-scroller', 60);
  await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('.dd-code .cm-scroller')!;
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect(drawer.locator('.cm-content')).toContainText(`row${BIG_LINES - 1} = compute`);
  await phase('scroll full file');
  await shoot('drawer-big-file-end');

  const lines = await drawer.locator('.cm-line').count();
  const nodes = await nodeCount(page);
  const long = Object.entries(phases)
    .filter(([name]) => !name.startsWith('screenshot') && !name.startsWith('idle'))
    .flatMap(([, tasks]) => tasks);
  console.log(JSON.stringify(phases));
  test.info().annotations.push({
    type: 'diff drawer perf',
    description: JSON.stringify({
      production: PRODUCTION,
      loadAverage: os.loadavg()[0],
      limitMs: LONG_TASK_MS,
      openMs,
      longTasks: long.length,
      maxLongTaskMs: Math.max(0, ...long),
      idleMaxLongTaskMs: Math.max(0, ...(phases['idle chat for 600 frames'] ?? [])),
      domNodesBefore: baseline,
      domNodesAfter: nodes,
      editorLines: lines,
      phases,
    }),
  });
  expect(lines).toBeLessThan(400);
  expect(nodes - baseline).toBeLessThan(4000);
  expect(Math.max(0, ...long)).toBeLessThan(LONG_TASK_MS);

  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(chip).toBeFocused();
});

test('the changes chip opens the drawer by shortcut, resizes and hands focus back @packaged', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await editedChat(page, repo.root);
  const chip = page.getByRole('button', { name: '1 line added, 0 removed in 1 file' });
  await expect(chip).toBeVisible({ timeout: 60_000 });
  await expect(chip).toContainText('+1−0');

  await page.getByRole('textbox', { name: 'Message' }).focus();
  await page.keyboard.press('ControlOrMeta+Shift+D');
  const drawer = page.getByRole('dialog', { name: 'Changes · 1 file' });
  await expect(drawer).toBeVisible();
  await expect(chip).toHaveAttribute('aria-expanded', 'true');
  const tree = drawer.getByRole('tree', { name: 'Changed files' });
  await expect(tree.getByRole('treeitem', { name: /^notes\.txt,/ })).toBeVisible();
  await expect(tree).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(drawer.getByRole('region', { name: 'Diff of notes.txt' })).toBeVisible();
  await drawer.getByRole('radio', { name: 'Split' }).click();
  await expect(drawer.locator('.cm-mergeView')).toBeVisible();
  await drawer.getByRole('button', { name: 'Wrap' }).click();
  await expect(drawer.getByRole('button', { name: 'Wrap' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const handle = drawer.getByRole('separator', { name: 'Resize changes drawer' });
  const before = (await drawer.boundingBox())!.width;
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => Math.round((await drawer.boundingBox())!.width))
    .toBe(Math.round(before + 24));
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 103, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await drawer.boundingBox())!.width))
    .toBe(Math.round(before - 76));
  const threadBox = await page.locator('.thread-wrap, .thread').first().boundingBox();
  expect(threadBox?.width ?? 0).toBeGreaterThan(400);

  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeFocused();
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ControlOrMeta+Shift+D');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Close changes' }).click();
  await expect(drawer).toHaveCount(0);
});

test('word marks show only for a real edit of a line and removed lines are numbered', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  repo.commit('rewrite.ts', REWRITE_BEFORE);
  repo.commit('edit.ts', EDIT_BEFORE);
  await editedChat(page, repo.root);
  writeFileSync(path.join(repo.work(), 'rewrite.ts'), REWRITE_AFTER);
  writeFileSync(path.join(repo.work(), 'edit.ts'), EDIT_AFTER);
  await page.reload();
  const chip = page.getByRole('button', { name: /removed in 3 files$/ });
  await expect(chip).toBeVisible({ timeout: 60_000 });
  await chip.click();
  const drawer = page.getByRole('dialog', { name: 'Changes · 3 files' });
  const tree = drawer.getByRole('tree', { name: 'Changed files' });
  const code = drawer.locator('.dd-code');
  const removed = code.locator('.cm-deletedChunk .cm-deletedLine');
  const before = (selector: string) =>
    code
      .locator(selector)
      .evaluateAll((lines) => lines.map((line) => getComputedStyle(line, '::before').content));

  await tree.getByRole('treeitem', { name: /edit\.ts/ }).click();
  await expect(code.locator('.cm-deletedChunk .dd-word')).toHaveText(['changed']);
  await expect(code.locator('.cm-changedLine .dd-word')).toHaveText(['updated']);
  await expect(code.locator('.cm-changedText, .cm-deletedText')).toHaveCount(0);
  await expect(removed).toHaveText([/noun \+ ' changed';$/, 'task();']);
  await expect(code.locator('.dd-old-rows')).toHaveText(['6', '11']);
  await expect(code.locator('.cm-changedLine')).toHaveCount(3);
  await expect(removed.first().locator('span[class]:not(.dd-word)').first()).toBeVisible();
  expect(await before('.cm-changedLine')).toEqual(['"+"', '"+"', '"+"']);
  expect(await before('.cm-deletedChunk .cm-deletedLine')).toEqual(['"−"', '"−"']);
  const paint = await code.evaluate((root) => {
    const background = (selector: string) =>
      getComputedStyle(root.querySelector(selector)!).backgroundColor;
    return {
      inserted: background('ins.cm-insertedLine'),
      deleted: background('.cm-deletedLine del'),
      line: background('.cm-changedLine'),
      word: background('.cm-changedLine .dd-word'),
      radius: getComputedStyle(root.querySelector('.dd-word')!).borderRadius,
    };
  });
  expect(paint.inserted).toBe('rgba(0, 0, 0, 0)');
  expect(paint.deleted).toBe('rgba(0, 0, 0, 0)');
  expect(paint.word).not.toBe(paint.line);
  expect(paint.radius).toBe('3px');
  await expect(code.locator('.dd-old-numbers .cm-gutterElement:visible')).toHaveText(
    Array.from({ length: 16 }, (_, index) => String(index + 1)),
  );
  await expect(code.locator('.cm-lineNumbers .cm-gutterElement:visible')).toHaveText(
    Array.from({ length: 17 }, (_, index) => String(index + 1)),
  );

  await drawer.getByRole('radio', { name: 'Split' }).click();
  await expect(code.locator('.cm-merge-a .dd-word')).toHaveText(['changed']);
  await expect(code.locator('.cm-merge-b .dd-word')).toHaveText(['updated']);
  await expect(code.locator('.cm-merge-a .cm-changedLine')).toHaveCount(2);
  expect(await before('.cm-merge-a .cm-changedLine')).toEqual(['"−"', '"−"']);

  await tree.getByRole('treeitem', { name: /rewrite\.ts/ }).click();
  await expect(code.locator('.cm-merge-b .cm-changedLine')).toHaveCount(30);
  await expect(code.locator('.dd-word, .cm-changedText')).toHaveCount(0);
  await drawer.getByRole('radio', { name: 'Unified' }).click();
  await expect(removed).toHaveCount(21);
  await expect(code.locator('.cm-changedLine')).toHaveCount(30);
  await expect(code.locator('.dd-word, .cm-changedText, .cm-deletedText')).toHaveCount(0);
  const rows = code.locator('.dd-old-rows > div');
  await expect(rows).toHaveCount(21);
  await expect(rows.first()).toHaveText('11');
  await expect(rows.last()).toHaveText('31');

  await page.setViewportSize({ width: 900, height: 900 });
  await drawer.getByRole('button', { name: 'Wrap' }).click();
  await drawer.getByRole('separator', { name: 'Resize changes drawer' }).focus();
  for (let press = 0; press < 12; press++) await page.keyboard.press('ArrowRight');
  const heights = (selector: string) =>
    code
      .locator(selector)
      .evaluateAll((lines) => lines.map((line) => Math.round(line.getBoundingClientRect().height)));
  await expect
    .poll(async () => Math.max(...(await heights('.cm-deletedChunk .cm-deletedLine'))))
    .toBeGreaterThan(30);
  await expect
    .poll(() => heights('.dd-old-rows > div'))
    .toEqual(await heights('.cm-deletedChunk .cm-deletedLine'));
});

test('lines picked in a diff become a comment in the message', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  repo.commit('edit.ts', EDIT_BEFORE);
  await editedChat(page, repo.root);
  writeFileSync(path.join(repo.work(), 'edit.ts'), EDIT_AFTER);
  await page.reload();
  const chip = page.getByRole('button', { name: /removed in 2 files$/ });
  await expect(chip).toBeVisible({ timeout: 60_000 });
  await chip.click();
  const drawer = page.getByRole('dialog', { name: 'Changes · 2 files' });
  await drawer
    .getByRole('tree', { name: 'Changed files' })
    .getByRole('treeitem', { name: /edit\.ts/ })
    .click();
  const changed = drawer.locator('.dd-code .cm-changedLine').first();
  await expect(changed).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Comment' })).toHaveCount(0);

  await changed.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  const picked = drawer.locator('.dd-sel [role=status]');
  await expect(picked).toHaveText(/^Lines \d+–\d+ selected$/);
  const lines = ((await picked.textContent()) ?? '').replace(' selected', '').toLowerCase();

  await expect(drawer.locator('.dd-code .dd-picked')).toHaveCount(2);
  await page.screenshot({ path: path.join(SHOTS, 'comment-bar.png') });
  await drawer.getByRole('button', { name: 'Comment' }).click();
  const card = drawer.getByRole('region', { name: `Comment on ${lines}` });
  const note = card.getByRole('textbox', { name: 'What should change here?' });
  await expect(note).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(drawer).toBeVisible();

  await drawer.getByRole('button', { name: 'Comment' }).click();
  await note.fill('Keep the old wording here.');
  await page.screenshot({ path: path.join(SHOTS, 'comment-card.png'), animations: 'disabled' });
  await card.getByRole('button', { name: 'Add note' }).click();
  await expect(card).toHaveCount(0);
  await expect(drawer.getByText('Note added.')).toBeVisible();
  await expect(drawer.locator('.dd-code .dd-picked')).toHaveCount(0);

  await expect(drawer.getByRole('button', { name: 'Notes 1' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.reload();
  await page.getByRole('button', { name: /removed in 2 files$/ }).click();
  const notes = drawer.getByRole('region', { name: 'Notes' });
  await expect(notes.getByText('Keep the old wording here.')).toBeVisible();
  await notes.getByRole('button', { name: 'Add 1 note to message' }).click();
  await expect(notes.getByText('Added 1 note to your message. Not sent yet.')).toBeVisible();
  await expect(notes.getByText('In message', { exact: true })).toBeVisible();
  await expect(notes.getByRole('button', { name: /^Resolve note on / })).toBeVisible();

  const quotes = page.getByRole('group', { name: 'Quotes' });
  await expect(quotes.getByText(`edit.ts, ${lines}`)).toBeVisible();
  await expect(quotes.getByText('Keep the old wording here.')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'comment-chip.png') });

  await drawer.getByRole('button', { name: 'Close changes' }).click();
  await page.getByRole('button', { name: 'Send 1 comment' }).click();
  const sent = page.locator('.bubble').last();
  await expect(sent.locator('.msg-quote-lead')).toHaveText('Comments on the changes:');
  await expect(sent).toContainText(`In edit.ts, ${lines}:`);
  await expect(sent).toContainText('Keep the old wording here.');
  await expect(quotes).toHaveCount(0);
});
