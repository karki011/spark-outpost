import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';

test('a camp lesson requires approval and pauses when the script changes', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  const root = await mkdtemp(path.join(tmpdir(), 'camp-review-'));
  const db = openTestDb();
  try {
    const save = (script: string) =>
      writeFile(
        path.join(root, 'package.json'),
        JSON.stringify({ packageManager: 'pnpm@10.1.0', scripts: { test: script } }),
      );
    await save('vitest');
    await db.query(
      "INSERT INTO projects (id, workspace_id,name,root_path) SELECT $1,id,'Storefront',$2 FROM workspaces LIMIT 1",
      [randomUUID(), root],
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await openChats(page);
    await clickSettings(page);
    await page.getByRole('tab', { name: 'Memory' }).click();
    const region = page.getByRole('region', { name: 'Camp lessons' });
    const shoot = async (name: string) => {
      if (process.env.SPARK_MEMORY_SHOTS) {
        await region.screenshot({
          path: path.join(process.env.SPARK_MEMORY_SHOTS, name + '.png'),
          animations: 'disabled',
        });
      }
    };
    await region.getByRole('button', { name: 'Storefront' }).click();
    const toggle = region.getByRole('switch', { name: 'Use lessons in this camp' });
    await expect(toggle).not.toBeChecked();
    await shoot('off');
    await toggle.click();
    const script = region.getByRole('listitem', { name: /test script/ });
    await script.getByRole('button', { name: 'Dismiss' }).click();
    await script.getByRole('button', { name: 'Restore' }).click();
    await script.getByRole('button', { name: 'Keep' }).click();
    await expect(script.getByText('Kept')).toBeVisible();
    await shoot('kept');
    await save('changed');
    await region.getByRole('button', { name: 'Check again' }).click();
    await expect(region.getByText(/Paused/)).toBeVisible();
    await shoot('paused');
    await region.getByRole('button', { name: 'Remove', exact: true }).click();
    await region.getByRole('button', { name: 'Remove lesson' }).click();
    await expect(script.getByRole('button', { name: 'Keep' })).toBeVisible();
  } finally {
    await db.end();
    await rm(root, { recursive: true, force: true });
  }
});
