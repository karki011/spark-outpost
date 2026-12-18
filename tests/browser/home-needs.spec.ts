import { openDestination } from './command-menu.ts';
import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { askBox, home, homeSection as section } from './home-kit.ts';
import { seedChats } from './sidebar-seed.ts';

async function seedMix() {
  await seedChats([
    { title: 'Current chat' },
    { title: 'Ship the notes', run: { status: 'succeeded' }, unread: true },
    { title: 'Mock fetch', run: { status: 'failed', error: 'Rate limit reached.' }, unread: true },
    {
      title: 'Deploy the site',
      run: { status: 'awaiting_approval' },
      approval: { kind: 'execute', title: 'Deploy', command: 'pnpm deploy' },
    },
    { title: 'Filter chips overflow', run: { status: 'running' } },
  ]);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 10, 11, 0, 0));
  await resetTestDatabase({ onboarded: true });
});

test('Home is the strip, the message box, what needs you, then what is working now', async ({
  page,
}) => {
  await seedMix();
  await page.goto('/');
  await openDestination(page, 'Home');

  await expect(home(page).getByRole('heading', { level: 1 })).toHaveText('Ask Spark');
  await expect(home(page).locator('.hside-line')).toHaveText('2 items need you; 1 job is running.');
  const needs = section(page, /^Needs you/);
  await expect(needs.locator('.hrow-m b')).toHaveText(['Deploy the site', 'Mock fetch']);
  await expect(needs.locator('.hstat')).toHaveText(['Waiting', 'Failed']);
  await expect(needs.getByRole('button', { name: 'Allow once: Deploy the site' })).toBeVisible();
  await expect(needs.getByRole('button', { name: 'Deny: Deploy the site' })).toBeVisible();
  await expect(home(page).locator('.btn.primary')).toHaveCount(1);

  const working = section(page, /^Working now/);
  await expect(working.locator('.hrow-m b')).toHaveText(['Filter chips overflow']);
  await expect(working.locator('.hrow-m small')).toHaveText(['Chat · No camp · No Spark']);
  await expect(home(page).locator('.hrow', { hasText: 'Ship the notes' })).toHaveCount(0);

  const order = await home(page).evaluate((root) =>
    [...root.querySelectorAll('.hstrip, .hbox, .home-needs, .home-working')].map((node) =>
      node.className.split(' ').at(-1),
    ),
  );
  expect(order).toEqual(['hstrip', 'hbox', 'home-needs', 'home-working']);
});

test('Needs you is left out when nothing waits', async ({ page }) => {
  await seedChats([{ title: 'Filter chips overflow', run: { status: 'running' } }]);
  await page.goto('/');
  await openDestination(page, 'Home');

  await expect(section(page, /^Working now/)).toContainText('Filter chips overflow');
  await expect(section(page, /^Needs you/)).toHaveCount(0);
  await expect(home(page).locator('.hside-line')).toHaveText(
    'Nothing needs you; 1 job is running.',
  );
});

test('keyboard order runs from the strip to the message box, then what needs you', async ({
  page,
}) => {
  await seedMix();
  await page.goto('/');
  await openDestination(page, 'Home');
  await expect(section(page, /^Needs you/)).toBeVisible();
  await home(page).getByRole('button', { name: 'New Spark' }).focus();

  const seen: string[] = [];
  for (let press = 0; press < 40; press += 1) {
    const where = await page.evaluate(() => {
      const active = document.activeElement;
      if (active?.closest('.hstrip')) return 'strip';
      if (active?.closest('.hbox')) return 'box';
      if (active?.closest('.home-needs')) return 'needs';
      if (active?.closest('.home-working')) return 'working';
      return 'outside';
    });
    seen.push(where);
    if (where === 'working') break;
    await page.keyboard.press('Tab');
  }
  const order = seen.filter((place, index) => place !== seen[index - 1] && place !== 'outside');
  expect(order).toEqual(['strip', 'box', 'needs', 'working']);
});

test('the message box keeps its text and focus when a card starts waiting', async ({ page }) => {
  await seedChats([{ title: 'Overnight refactor', run: { status: 'running' } }]);
  await page.goto('/');
  await openDestination(page, 'Home');
  await expect(section(page, /^Needs you/)).toHaveCount(0);

  const input = askBox(page);
  await input.click();
  await input.fill('half a thought');
  await seedChats([
    {
      title: 'Deploy the site',
      run: { status: 'awaiting_approval' },
      approval: { kind: 'execute', title: 'Deploy', command: 'pnpm deploy' },
    },
  ]);
  await expect(section(page, /^Needs you/)).toContainText('Deploy the site', { timeout: 15_000 });
  await expect(input).toHaveValue('half a thought');
  await expect(input).toBeFocused();
});

test('on a phone Needs you comes before the message box and nothing scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedMix();
  await page.goto('/');
  await openDestination(page, 'Home');
  await expect(section(page, /^Needs you/)).toBeVisible();

  const tops = await home(page).evaluate((root) =>
    ['.home-needs', '.hbox'].map(
      (selector) => root.querySelector(selector)!.getBoundingClientRect().top,
    ),
  );
  expect(tops[0]).toBeLessThan(tops[1]!);
  const overflow = await home(page)
    .locator('.home')
    .evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
