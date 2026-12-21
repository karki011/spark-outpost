import { expect, test, type Page } from '@playwright/test';
import { ensureLocalWorkspace } from '../../apps/server/src/persistence/conversations.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';

const HOUR = 60 * 60 * 1000;

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

async function seedPlan(fiveHour = 0.42, kind: 'account' | 'api_key' = 'account'): Promise<void> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    await db.query(
      `INSERT INTO provider_model_access (workspace_id, provider, method, account_kind, account_label)
       VALUES ($1, 'claude', 'cli', $2, 'Claude Max')
       ON CONFLICT (workspace_id, provider) DO UPDATE SET account_kind = EXCLUDED.account_kind`,
      [workspaceId, kind],
    );
    const windows = [
      ['five_hour', fiveHour, new Date(Date.now() + 2 * HOUR)],
      ['seven_day', 0.18, new Date(Date.now() + 72 * HOUR)],
    ] as const;
    for (const [window, used, resetsAt] of windows) {
      await db.query(
        `INSERT INTO provider_plan_limits
           (workspace_id, provider, plan_window, account_label, used, resets_at, limited, observed_at)
         VALUES ($1, 'claude', $2, 'Claude Max', $3, $4, false, now())
         ON CONFLICT (workspace_id, provider, plan_window) DO UPDATE SET used = EXCLUDED.used`,
        [workspaceId, window, used, resetsAt],
      );
    }
    await db.query(
      `INSERT INTO provider_extra_usage
         (workspace_id, provider, account_label, status, in_use, disabled_reason, observed_at)
       VALUES ($1, 'claude', 'Claude Max', 'rejected', false, 'out_of_credits', now())
       ON CONFLICT (workspace_id, provider) DO NOTHING`,
      [workspaceId],
    );
  } finally {
    await db.end();
  }
}

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Camps' });
const ring = (page: Page) => page.locator('.plan-ring');

test('the plan ring shows the most used window and its tooltip names each window', async ({
  page,
}) => {
  await seedPlan(0.74);
  await page.goto('/');
  await expect(ring(page)).toHaveText('74%');
  await expect(ring(page)).toHaveAccessibleDescription(
    /Claude plan 5-hour: 74% · resets .+ Week: 18% · resets .+ Extra usage: not available · out of credits As of the last reply at/,
  );

  await ring(page).hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('5-hour 74% · resets');
  await expect(tip).toContainText('Week 18% · resets');
  await expect(tip).toContainText('Extra usage not available · out of credits');
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);

  await ring(page).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(ring(page)).toBeFocused();
  await expect(page.getByRole('tooltip')).toContainText('5-hour 74%');
});

test('the profile ring remains visible below 70% and updates on reload', async ({ page }) => {
  await seedPlan(0.69);
  await page.goto('/');
  await expect(sidebar(page).getByRole('button', { name: /^Search & commands/ })).toBeVisible();
  await expect(ring(page)).toHaveText('69%');
  await ring(page).hover();
  await expect(page.getByRole('tooltip')).toContainText('5-hour 69%');
  if (process.env.CONSENT_SHOTS) {
    const box = await page.locator('.rail-bottom').boundingBox();
    if (box)
      await page.screenshot({
        path: process.env.CONSENT_SHOTS + '/profile.png',
        clip: {
          x: 0,
          y: Math.max(0, box.y - 215),
          width: Math.ceil(box.x + box.width + 80),
          height: box.height + 220,
        },
        animations: 'disabled',
      });
  }

  await seedPlan(0.7);
  await page.reload();
  await expect(ring(page)).toHaveText('70%');
});

test('there is no plan ring without plan data or for an API-key sign-in', async ({ page }) => {
  await page.goto('/');
  await expect(sidebar(page).getByRole('button', { name: /^Search & commands/ })).toBeVisible();
  await expect(ring(page)).toHaveCount(0);

  await seedPlan(0.9, 'api_key');
  await page.reload();
  await expect(sidebar(page).getByRole('button', { name: /^Search & commands/ })).toBeVisible();
  await expect(ring(page)).toHaveCount(0);
});

test('the Work panel cost tab shows the plan limits of the chat provider', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await seedPlan();
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Fix the date divider #plan');
  await input.press('Enter');
  await expect(page.locator('.todo-line')).toContainText('3 of 3 done', { timeout: 20_000 });

  await expect(ring(page)).toHaveText('42%');
  const panel = page.getByRole('complementary', { name: 'Work panel' });
  await panel.getByRole('button', { name: /^Cost(?: ·|$)/ }).click();
  const plan = panel.getByRole('region', { name: 'Claude plan limits' });
  await expect(plan.getByRole('progressbar', { name: '5-hour limit used' })).toHaveAttribute(
    'aria-valuenow',
    '42',
  );
  await expect(plan.getByRole('progressbar', { name: 'Week limit used' })).toHaveAttribute(
    'aria-valuenow',
    '18',
  );
  await expect(plan).toContainText('Extra usage: not available · out of credits');
});

test('the narrow sidebar opens the plan details next to the profile', async ({ page }) => {
  await seedPlan();
  await page.setViewportSize({ width: 390, height: 844 });
  await openChats(page);
  await page.locator('.rail [aria-label="More"]').click();
  await expect(ring(page)).toContainText('42%');
  await ring(page).click();
  const profile = page.getByRole('dialog', { name: 'Profile' });
  await expect(profile).toContainText('5-hour · 42% · resets');
  await expect(profile).toBeInViewport({ ratio: 1 });
  if (process.env.CONSENT_SHOTS)
    await page.screenshot({
      path: process.env.CONSENT_SHOTS + '/mobile-profile.png',
      animations: 'disabled',
    });
});

test('the profile shows only providers with reported usage, including zero', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  const loaded = page.waitForResponse('**/usage/plan-limits');
  await page.goto('/');
  await loaded;
  await expect(sidebar(page).getByRole('button', { name: /^Search & commands/ })).toBeVisible();
  await expect(ring(page)).toHaveCount(0);
  await seedPlan(0.42);
  await page.reload();
  await expect(ring(page)).toHaveText('42%');
  await ring(page).hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('5-hour 42%');
  await expect(tip).not.toContainText(/Codex|No usage limit reported/);
  await expect(tip).toBeInViewport({ ratio: 1 });
  if (process.env.CONSENT_SHOTS)
    await page.screenshot({
      path: process.env.CONSENT_SHOTS + '/providers.png',
      clip: { x: 0, y: page.viewportSize()!.height - 380, width: 410, height: 380 },
      animations: 'disabled',
    });
  const button = ring(page);
  await page.route('**/usage/plan-limits', (route) =>
    route.fulfill({
      json: {
        plans: [
          ['claude', 0],
          ['codex', 83],
        ].map(([provider, usedPercent]) => ({
          provider,
          windows: [
            {
              window: 'five_hour',
              usedPercent,
              limited: false,
              observedAt: new Date().toISOString(),
              resetsAt: new Date(Date.now() + 3600000).toISOString(),
            },
          ],
          extraUsage: null,
        })),
      },
    }),
  );
  await page.reload();
  await expect(button).toHaveText('83%');
  await button.hover();
  await expect(tip).toContainText('Codex 5-hour 83%');
  await expect(tip).toContainText('Claude 5-hour 0%');
  if (process.env.CONSENT_SHOTS)
    await page.screenshot({
      path: process.env.CONSENT_SHOTS + '/both.png',
      clip: { x: 0, y: page.viewportSize()!.height - 340, width: 410, height: 340 },
      animations: 'disabled',
    });
});
