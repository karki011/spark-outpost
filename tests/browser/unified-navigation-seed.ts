import { expect, type Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';

const shots = process.env.SPARK_NAV_SHOTS;

export async function capture(page: Page, name: string) {
  if (shots) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' });
  }
}

export async function captureClip(page: Page, name: string, width: number, height: number) {
  if (shots)
    await page.screenshot({
      path: path.join(shots, name + '.png'),
      animations: 'disabled',
      clip: { x: 0, y: 0, width, height },
    });
}

export async function seedNavigation(page: Page): Promise<string> {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await page.emulateMedia({ colorScheme: 'dark' });
  const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spark-nav-')));
  const ids: string[] = [];
  for (const name of [
    'feature-web-apps',
    'telemetry-pipeline',
    'spark-outpost',
    'data-access-controls',
  ]) {
    const rootPath = path.join(base, name);
    mkdirSync(rootPath);
    const response = await page.request.post('/api/projects', { data: { rootPath } });
    expect(response.ok()).toBe(true);
    ids.push((await response.json()).id);
  }
  await seedChats(
    [
      'AI Signals reports',
      'Reconcile session counts',
      'Polish the My Work table',
      'Scout voice controls',
      'Backfill missing events',
      'Camp World lighting',
      'Review permissions drawer',
      'Update role scopes',
    ].map((title, i) => ({
      title,
      projectIds: [ids[[0, 1, 0, 2, 1, 2, 0, 3][i]!]!],
      minutesAgo: i + 1,
      run: { status: i === 1 || i === 5 ? 'running' : 'succeeded' },
    })),
  );
  return base;
}
