import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { linkedChat, resetWithAgents, type ChatRepo } from './project-chat-kit.ts';
import { DESKTOP, PHONE, sizeName, type Size } from './responsive-kit.ts';

const SHORT_NAME = 'api';
const LONG_NAME = 'research-ai-managed-services-platform-monorepo';
const NARROW_DESKTOP: Size = { width: 900, height: 900 };
const SPLIT_PANE_WIDE: Size = { width: 780, height: 900 };
const SMALL_PHONE: Size = { width: 320, height: 844 };
const SIZES = [DESKTOP, NARROW_DESKTOP, SPLIT_PANE_WIDE, PHONE, SMALL_PHONE];

interface BarLayout {
  barHeight: number;
  composerHeight: number;
  rows: number;
  spills: boolean;
  overlaps: boolean;
  fixedControls: Record<string, number>;
  nameClipped: boolean;
  nameWidth: number;
}

let folders: string[] = [];

test.describe.configure({ timeout: 120_000 });

test.beforeEach(async () => {
  await resetWithAgents();
  folders = [];
});

test.afterEach(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

function campNamed(name: string): ChatRepo {
  const parent = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-camp-name-')));
  folders.push(parent);
  const root = path.join(parent, name);
  mkdirSync(root);
  writeFileSync(path.join(root, 'notes.txt'), 'start\n');
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'base');
  return { root } as ChatRepo;
}

function barLayout(page: Page): Promise<BarLayout> {
  return page.evaluate(() => {
    const bar = document.querySelector('.main[data-welcome] .comp-bar')!;
    const composer = bar.closest('.composer')!;
    const barBox = bar.getBoundingClientRect();
    const controls = [
      ...bar.querySelectorAll(
        '.plus-wrap, .ctx-repo, .ctx-place, .ctx-details, .comp-foot-end, .mpicker, .send',
      ),
    ]
      .map((control) => control.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .toSorted((a, b) => a.left - b.left);
    const centers = controls.map((box) => Math.round((box.top + box.bottom) / 2 / 4));
    const width = (selector: string) =>
      Math.round(bar.querySelector(selector)?.getBoundingClientRect().width ?? 0);
    const name = bar.querySelector('.ctx-repo .ctx-name')!;
    return {
      barHeight: barBox.height,
      composerHeight: composer.getBoundingClientRect().height,
      rows: new Set(centers).size,
      spills: controls.some(
        (box) => box.left < barBox.left - 0.5 || box.right > barBox.right + 0.5,
      ),
      overlaps: controls.some((box, index) => {
        const next = controls[index + 1];
        return next !== undefined && box.right > next.left + 0.5;
      }),
      fixedControls: {
        add: width('.plus-wrap'),
        permissions: width('.comp-foot-end'),
        place: width('.ctx-place'),
        details: width('.ctx-details'),
        model: width('.mpicker'),
        send: width('.send'),
      },
      nameClipped: name.scrollWidth > name.clientWidth,
      nameWidth: name.clientWidth,
    };
  });
}

async function settledLayout(page: Page): Promise<BarLayout> {
  let last = '';
  await expect
    .poll(
      async () => {
        const previous = last;
        last = JSON.stringify(await barLayout(page));
        return last === previous;
      },
      { intervals: [200] },
    )
    .toBe(true);
  return JSON.parse(last) as BarLayout;
}

async function layouts(page: Page, name: string): Promise<Map<string, BarLayout>> {
  await page.setViewportSize(DESKTOP);
  await linkedChat(page, campNamed(name));
  await expect(page.locator('.main[data-welcome] .ctx-repo')).toHaveAccessibleName(
    `Camp folders: ${name}`,
  );
  const measured = new Map<string, BarLayout>();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect(page.locator('.main[data-welcome] .send')).toBeInViewport();
    measured.set(sizeName(size), await settledLayout(page));
  }
  return measured;
}

test('a long camp name leaves the new chat message box as it is with a short one', async ({
  page,
}) => {
  const short = await layouts(page, SHORT_NAME);
  const long = await layouts(page, LONG_NAME);

  for (const size of SIZES.map(sizeName)) {
    const withShort = short.get(size)!;
    const withLong = long.get(size)!;
    expect(withShort.rows, `${size} short name rows`).toBe(1);
    expect(withLong.rows, `${size} long name rows`).toBe(1);
    expect(withLong.spills, `${size} long name spills`).toBe(false);
    expect(withLong.overlaps, `${size} long name overlaps`).toBe(false);
    expect(withShort.overlaps, `${size} short name overlaps`).toBe(false);
    expect(withLong.barHeight, `${size} bar height`).toBe(withShort.barHeight);
    expect(withLong.composerHeight, `${size} box height`).toBe(withShort.composerHeight);
    expect(withLong.fixedControls, `${size} control widths`).toEqual(withShort.fixedControls);
    expect(withShort.nameClipped, `${size} short name clipped`).toBe(false);
  }

  const desktop = long.get(sizeName(DESKTOP))!;
  expect(desktop.nameWidth).toBeGreaterThan(200);
  expect(desktop.nameClipped).toBe(true);

  await page.setViewportSize(DESKTOP);
  const chip = page.locator('.main[data-welcome] .ctx-repo');
  await chip.hover();
  await expect(page.getByRole('tooltip')).toContainText(LONG_NAME);
});
