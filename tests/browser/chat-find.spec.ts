import { expect, test, type Locator, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openHeavyChat } from './heavy-chat.ts';
import { startFixtureTerminal } from './native-terminal-fixture.ts';
import { openChats } from './navigation.ts';
import { send, turnDone } from './project-chat-kit.ts';
import { expectInsideViewport, openTouch, smallTapTargets } from './responsive-kit.ts';
import { seedChats } from './sidebar-seed.ts';

type Scope = Page | Locator;

const bar = (scope: Scope) => scope.getByRole('search', { name: 'Find in chat' });
const field = (scope: Scope) => scope.getByRole('searchbox', { name: 'Find in chat' });
const count = (scope: Scope) => bar(scope).getByRole('status');
const composer = (scope: Scope) => scope.getByRole('textbox', { name: 'Message' });
const highlighted = (page: Page, name: string) =>
  page.evaluate(
    (highlight) => [...(CSS.highlights.get(highlight) ?? [])].map((range) => range.toString()),
    name,
  );

async function newChat(page: Page) {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
}

async function currentIsInView(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const [range] = CSS.highlights.get('spark-find-current') ?? [];
        if (!(range instanceof Range)) return false;
        const match = range.getBoundingClientRect();
        const thread = document.querySelector('.thread')!.getBoundingClientRect();
        return match.height > 0 && match.top >= thread.top && match.bottom <= thread.bottom;
      }),
    )
    .toBe(true);
}

test('finds text in a turn far above, whatever its case and accents', async ({ page }) => {
  test.setTimeout(120_000);
  await resetTestDatabase({ onboarded: true });
  await openHeavyChat(page);
  await composer(page).focus();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(field(page)).toBeFocused();

  await field(page).fill('TÚRN 3: FIX');
  await expect(count(page)).toHaveText('1 of 1', { timeout: 60_000 });
  await expect.poll(() => highlighted(page, 'spark-find-current')).toEqual(['Turn 3: fix']);
  await currentIsInView(page);

  await field(page).fill('checked 1');
  await expect(count(page)).toHaveText(/^\d+ of 11$/);
  const stops = new Set<string | null>();
  for (let step = 0; step < 11; step += 1) {
    const before = await count(page).textContent();
    stops.add(before);
    await field(page).press('Enter');
    await expect(count(page)).not.toHaveText(before!);
    await currentIsInView(page);
  }
  expect(stops.size).toBe(11);
  const here = await count(page).textContent();
  await field(page).press('Shift+Enter');
  await expect(count(page)).not.toHaveText(here!);

  await field(page).fill('no such words');
  await expect(count(page)).toHaveText('No matches');
  await field(page).press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(composer(page)).toBeFocused();
  expect(await highlighted(page, 'spark-find')).toEqual([]);
  expect(await highlighted(page, 'spark-find-current')).toEqual([]);
});

test('counts a match inside a closed fold and opens the fold', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, collapseTurns: true });
  await newChat(page);
  await send(page, 'Check the invoices #commentary');
  await turnDone(page);
  const fold = page.getByRole('button', { name: /^Worked/ });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('read the message before');
  await expect(count(page)).toHaveText('1 of 1');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('I will read the message before I answer.')).toBeVisible();
  await currentIsInView(page);
});

test('counts text as it streams in without moving the reader', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await newChat(page);
  const paragraph = 'streaming words keep arriving one after another '.repeat(6);
  await send(page, Array.from({ length: 8 }, () => paragraph).join('\n\n'));
  await expect(page.locator('.msg.ai .md').first()).toContainText('streaming words');

  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('streaming words');
  await expect(count(page)).toHaveText(/^\d+ of \d+\+?$/);
  await currentIsInView(page);
  const top = await page.locator('.thread').evaluate((thread) => thread.scrollTop);
  await turnDone(page);
  await expect(count(page)).toHaveText(/ of 96$/);
  expect(await page.locator('.thread').evaluate((thread) => thread.scrollTop)).toBe(top);
});

test('Escape in the find bar leaves the running turn alone', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await newChat(page);
  await send(page, 'Fix the divider #plan #slow');
  await expect(page.locator('.todo-line')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('divider');
  await field(page).press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await turnDone(page);
});

test('only the focused side of a split chat finds', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedChats([
    { title: 'Left', message: 'Plan the launch', run: { status: 'succeeded' } },
    { title: 'Right', message: 'Plan the login', run: { status: 'succeeded' } },
  ]);
  await openChats(page);
  await page
    .getByRole('navigation', { name: 'Camps' })
    .getByRole('listitem')
    .filter({ hasText: 'Right' })
    .locator('.row-open')
    .click({ modifiers: ['Alt'] });
  const left = page.getByRole('main');
  const right = page.getByRole('region', { name: /^Right chat: / });
  await expect(right).toHaveAccessibleName(/, focused$/);
  await expect(composer(right)).toBeVisible();

  await page.keyboard.press('ControlOrMeta+f');
  await field(right).fill('plan the');
  await expect(count(right)).toHaveText('1 of 1');
  await expect(bar(left)).toHaveCount(0);

  await composer(left).click();
  await expect.poll(() => highlighted(page, 'spark-find-current')).toEqual([]);
  await page.keyboard.press('ControlOrMeta+f');
  await expect(field(left)).toBeFocused();
  await field(left).press('Escape');
  await expect(composer(left)).toBeFocused();
  await expect(bar(right)).toBeVisible();
});

test('opens from the chat menu on a narrow phone and fits it', async ({ browser }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([{ title: 'Launch', message: 'Plan the launch', run: { status: 'succeeded' } }]);
  const page = await openTouch(browser, { width: 320, height: 700 }, 'chats');
  await page.getByRole('button', { name: /^Chat actions/ }).tap();
  await page.getByRole('menuitem', { name: 'Find in chat' }).tap();
  await expect(field(page)).toBeFocused();
  await field(page).fill('launch');
  await expect(count(page)).toHaveText('1 of 1');
  await expectInsideViewport(page, bar(page));
  await expectInsideViewport(page, bar(page).getByRole('button', { name: 'Close find' }));
  expect(await smallTapTargets(page, '.find-bar .icon-btn')).toEqual([]);
  await bar(page).getByRole('button', { name: 'Close find' }).tap();
  await expect(bar(page)).toHaveCount(0);
  await page.context().close();
});

test('a Terminal session offers no find', async ({ page }) => {
  test.setTimeout(60_000);
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await startFixtureTerminal(page);
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy chat link' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Find in chat' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(bar(page)).toHaveCount(0);
});
