import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { fakeHomeDesktop, openHome, island, openIsland } from './island-home-desktop.ts';
import { seedChats } from './sidebar-seed.ts';

const SHOTS = process.env.ISLAND_CODE_SHOTS ?? '';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
});

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({
    path: path.join(SHOTS, `island-code-${name}.png`),
    clip: { x: 180, y: 0, width: 920, height: 460 },
  });
}

const numbered = (change: (line: number) => string | null) =>
  Array.from({ length: 60 }, (_, index) => change(index + 1) ?? `const line${index + 1} = 0;`).join(
    '\n',
  ) + '\n';

test('an edit approval card shows its first changed lines as text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const markup = "const label = '<img src=x onerror=alert(1)>';";
  await seedChats([
    {
      title: 'Fix invoice totals',
      run: { status: 'awaiting_approval' },
      approval: {
        kind: 'edit',
        title: 'Edit src/invoice.ts',
        paths: ['src/invoice.ts'],
        diffs: [
          {
            path: 'src/invoice.ts',
            oldText: numbered(() => null),
            newText: numbered((line) => (line >= 20 && line < 23 ? markup : null)),
          },
        ],
      },
    },
  ]);
  await openIsland(page);
  await expect(island(page)).toHaveAttribute('data-view', 'peek');
  await expect(island(page).locator('.isl-pbadge')).toHaveText('1');
  await page.keyboard.press('Alt+Space');
  const card = island(page).getByRole('group', { name: /wants to change a file/ });
  await expect(card).toBeFocused();
  await expect(card).toContainText('src/invoice.ts');
  const hunk = card.getByRole('region', { name: 'First change to invoice.ts' });
  await expect(hunk).toContainText('const line18 = 0;');
  await expect(hunk).toContainText(markup);
  await expect(hunk.locator('img')).toHaveCount(0);
  await expect(hunk.locator('.dv-row')).toHaveCount(10);
  await expect(hunk).toContainText('1 more line');
  for (const name of [/Deny/, /Allow once/, 'Open chat', 'Later']) {
    await expect(card.getByRole('button', { name })).toBeVisible();
  }
  await page.keyboard.press('Tab');
  await expect(hunk).toBeFocused();
  const axe = await new AxeBuilder({ page }).include('.isl-card').analyze();
  expect(axe.violations).toEqual([]);
  await shot(page, 'approval-hunk');
});

test('an edit approval card for a secret file shows only its path', async ({ page }) => {
  await seedChats([
    {
      title: 'Rotate the token',
      run: { status: 'awaiting_approval' },
      approval: {
        kind: 'edit',
        title: 'Edit .env',
        paths: ['.env'],
        diffs: [
          {
            path: '.env',
            oldText: 'TOKEN=old-hidden-value\n',
            newText: 'TOKEN=new-hidden-value\n',
          },
        ],
      },
    },
  ]);
  await openIsland(page);
  await expect(island(page)).toHaveAttribute('data-view', 'peek');
  await expect(island(page).locator('.isl-pbadge')).toHaveText('1');
  await page.keyboard.press('Alt+Space');
  const card = island(page).getByRole('group', { name: /wants to change a file/ });
  await expect(card).toContainText('.env');
  await expect(card.getByRole('button', { name: /Allow once/ })).toBeVisible();
  await expect(card.getByRole('region')).toHaveCount(0);
  await expect(card).not.toContainText('hidden-value');
  await shot(page, 'approval-secret');
});

for (const view of ['quick', 'home']) {
  test(`long command keeps every decision in the Island window on ${view}`, async ({ page }) => {
    const command =
      Array.from(
        { length: 64 },
        (_, i) =>
          `printf 'Checking package ${i + 1} for missing dependencies and outdated imports\\n'`,
      ).join('\n') +
      '\n' +
      'x'.repeat(400);
    await seedChats([
      {
        title: 'Check dependencies',
        run: { status: 'awaiting_approval' },
        approval: {
          kind: 'execute',
          title: 'Can I rerun the dependency checks to see which packages failed?',
          command,
          payload: {
            agentReason: 'Dependency check details. '.repeat(18),
            asksBecause: 'This command is outside the camp’s allowlist.',
          },
        },
      },
    ]);
    if (view === 'home') await fakeHomeDesktop(page);
    await openIsland(page);
    await page.setViewportSize({ width: 1040, height: 600 });
    await expect(island(page)).toHaveAttribute('data-view', 'peek');
    if (view === 'home') await openHome(page);
    else await page.keyboard.press('Alt+Space');
    const card = island(page).locator(view === 'home' ? '.isl-focus' : '.isl-kcard');
    const preview = card.locator('.isl-code');
    await expect(preview).toHaveCount(0);
    await expect(card.locator(view === 'home' ? '.isl-focus-title' : '.isl-ttl')).toHaveText(
      'Can I rerun the dependency checks to see which packages failed?',
    );
    await expect(
      card.getByText('Can I rerun the dependency checks to see which packages failed?'),
    ).toBeInViewport();
    await expect(card.getByText('This command is outside the camp’s allowlist.')).toBeInViewport();
    const details = card.getByRole('region', { name: 'Permission details' });
    await expect(details.getByText('This command is outside the camp’s allowlist.')).toBeInViewport(
      { ratio: 1 },
    );
    await expect(card.locator('.isl-command-toggle code')).toContainText('Checking package 1');
    await details.focus();
    await page.keyboard.press('End');
    await expect.poll(() => details.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Home');
    const allow = card.getByRole('button', { name: /^Allow/ });
    await expect(allow).toBeEnabled();
    if (SHOTS) {
      await page.waitForTimeout(650);
      await page.screenshot({ path: path.join(SHOTS, view + '.png') });
    }
    await card.getByRole('button', { name: /Show full command/ }).click();
    await expect(preview).toContainText(command);
    if (SHOTS) {
      await page.waitForTimeout(650);
      await page.screenshot({ path: path.join(SHOTS, view + '-expanded.png') });
    }
    for (const name of [/^Allow/, /^Deny/, /^Open chat/, /^Later/])
      await expect(card.getByRole('button', { name })).toBeInViewport({ ratio: 1, timeout: 2000 });
    const before = await allow.boundingBox();
    await preview.focus();
    await page.keyboard.press('End');
    await expect
      .poll(() => preview.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeLessThan(2);
    expect(await preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await preview.evaluate((el) => el.scrollWidth)).toBe(
      await preview.evaluate((el) => el.clientWidth),
    );
    expect(await allow.boundingBox()).toEqual(before);
    await card.getByRole('button', { name: 'Hide command' }).click();
    await expect(preview).toHaveCount(0);
  });
}
