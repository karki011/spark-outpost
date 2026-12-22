import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  seedAnalytics,
  seedChatSuggestions,
  seedMemoryImpact,
  seedMergedPulls,
} from './analytics-seed.ts';
import { resetTestDatabase } from './database.ts';
import { openDestination } from './command-menu.ts';

const BLOCKING = new Set(['serious', 'critical']);

async function openAnalytics(page: Page) {
  await page.goto('/');
  await openDestination(page, 'Analytics');
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
}

async function openCalendar(page: Page) {
  await page.getByRole('radio', { name: /^Custom/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose a custom date range' });
  await expect(dialog).toBeVisible();
  return dialog;
}

function dayButton(dialog: Locator, day: number) {
  return dialog
    .locator('.rdp-month')
    .first()
    .locator('.rdp-day:not(.rdp-outside) .rdp-day_button')
    .filter({ hasText: new RegExp(`^${day}$`) });
}

async function showEarlierMonth(dialog: Locator) {
  const caption = dialog.locator('.rdp-caption_label');
  for (let step = 0; step < 2; step += 1) {
    const shown = (await caption.textContent()) ?? '';
    await dialog.getByRole('button', { name: /previous month/i }).click();
    await expect(caption).not.toHaveText(shown);
  }
}

async function blocking(page: Page, screen: string) {
  await page.evaluate(() => document.fonts.ready);
  const results = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .setLegacyMode(true)
    .analyze();
  return results.violations
    .filter((violation) => BLOCKING.has(violation.impact ?? ''))
    .map((violation) => ({
      screen,
      rule: violation.id,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

test.describe('with three months of history', () => {
  test.beforeEach(async () => {
    await resetTestDatabase({ onboarded: true });
    await seedAnalytics();
  });

  test('shows each tab with summaries, data tables and keyboard marks', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openAnalytics(page);
    const main = page.getByRole('main', { name: 'Analytics' });
    await expect(main.getByRole('region', { name: 'Spark health' })).toContainText('of 100');

    const activity = main.getByRole('region', { name: 'Activity' });
    await expect(activity.locator('.an-sum')).toContainText('turns on');
    await activity.getByRole('button', { name: 'Show data table' }).click();
    await expect(activity.getByRole('table', { name: 'Turns and spend per day' })).toBeVisible();
    await expect(activity.getByRole('button', { name: 'Hide data table' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    const days = activity.getByRole('group', { name: 'Turns per day' }).getByRole('img');
    await days.last().focus();
    await page.keyboard.press('ArrowLeft');
    await expect(days.nth((await days.count()) - 2)).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText(/turn|no turns/);

    await page.getByRole('tab', { name: 'Overview' }).press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Spend' })).toHaveAttribute('aria-selected', 'true');
    const tree = main.getByRole('region', { name: 'Where the money went' });
    await expect(
      tree
        .getByRole('group', { name: /Spend by camp/ })
        .getByRole('img')
        .first(),
    ).toHaveAttribute('aria-label', /spark-outpost|pantry-api|lumen-docs|No camp/);
    await expect(main.getByRole('region', { name: 'Cost per finished turn' })).toContainText(
      'per good outcome',
    );

    await page.getByRole('tab', { name: 'Overview' }).click();
    await page.getByRole('radio', { name: '7 days' }).click();
    await expect(activity.locator('.an-sum')).toContainText('turn');
  });

  test('shows what merged pull requests cost and how long they took', async ({ page }) => {
    const card = page.getByRole('region', { name: 'Merged pull requests' });
    await openAnalytics(page);
    await page.getByRole('tab', { name: 'Spend' }).click();
    await expect(card).toContainText('No merged pull requests in this range.');

    await seedMergedPulls();
    await openAnalytics(page);
    await page.getByRole('tab', { name: 'Spend' }).click();
    await expect(card.locator('.an-sum')).toContainText('3 pull requests from your chats merged.');
    await expect(card.locator('.an-stats')).toContainText('$2.25');
    await expect(card.locator('.an-stats')).toContainText('26h');
    await expect(card.locator('.an-stats')).toContainText('20h');
    await card.getByRole('button', { name: 'Show data table' }).click();
    const link = card.getByRole('link', { name: 'pantry/pantry-api#41' });
    await expect(link).toHaveAttribute('href', 'https://github.com/pantry/pantry-api/pull/41');
    await card.getByText('How this is worked out').click();
    await expect(card).toContainText('shared equally');
    expect(await blocking(page, 'Merged pull requests')).toEqual([]);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect
      .poll(() => page.locator('.an').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(0);
  });

  test('lists the five insight rows with a state and how each is worked out', async ({ page }) => {
    await openAnalytics(page);
    await page.getByRole('tab', { name: 'Overview' }).press('End');
    await expect(page.getByRole('tab', { name: 'Insights' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const main = page.getByRole('main', { name: 'Analytics' });
    for (const title of [
      'Prompt cache rebuilds',
      'Heavy context',
      'Effort level',
      'Stuck loops',
      'Approval cards',
    ]) {
      const row = main.getByRole('region', { name: title });
      await expect(row).toContainText(/Worth a look|Looks fine|Not enough data yet/);
      await row.getByText('How this is worked out').click();
      await expect(row.locator('.an-how p')).toBeVisible();
    }
    await expect(main.getByRole('region', { name: 'Effort level' })).toContainText(
      'Needs 20 turns at each of two effort levels of one model.',
    );
    await expect(main).toContainText('nothing here changes a setting');
  });

  test('compares memory use and filters the comparison independently by provider', async ({
    page,
  }) => {
    await seedMemoryImpact();
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/analytics/memory-impact?')) requests.push(request.url());
    });
    await openAnalytics(page);
    expect(requests).toHaveLength(0);
    await page.getByRole('tab', { name: 'Insights' }).click();
    const impact = page.getByRole('region', { name: 'Memory impact' });
    await expect(impact.getByRole('row', { name: /Corrected turns/ })).toBeVisible();
    await expect(impact.getByRole('columnheader', { name: /Before/ })).toContainText('turns');
    await expect(impact.getByRole('columnheader', { name: /After/ })).toContainText('turns');
    await expect(impact.getByRole('button', { name: /All Sparks/ })).toBeVisible();
    expect(await blocking(page, 'Memory impact')).toEqual([]);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(impact.getByRole('region', { name: 'Turn comparison' })).toBeVisible();
    expect(await impact.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await impact.getByText('Recent memory use and workspace totals').press('Enter');
    await expect(impact.getByText(/1 About me line/).first()).toBeVisible();
    await impact.getByText('How this is worked out').click();
    await expect(impact).toContainText('Older turns may have used memory too.');
    await impact.getByRole('button', { name: /Filter memory by providers/ }).press('Enter');
    await page.getByRole('menuitemradio', { name: 'Codex' }).press('Enter');
    await expect(impact).toContainText('No recorded memory use');
    await expect(impact.getByRole('table')).toHaveCount(0);
    expect(requests.at(-1)).toContain('provider=codex');
    await expect(page.getByRole('region', { name: 'Stuck loops' })).toBeVisible();
    await impact.getByRole('button', { name: /Filter memory by providers/ }).click();
    await page.getByRole('menuitemradio', { name: /Z.ai|GLM/ }).click();
    await expect(impact).toContainText('Each period needs 20 finished turns.');
    await expect(impact.getByRole('table')).toHaveCount(0);
  });

  test('keeps chat suggestions off until turned on, then adds or dismisses them', async ({
    page,
  }) => {
    await seedChatSuggestions();
    await openAnalytics(page);
    await page.getByRole('tab', { name: 'Insights' }).click();
    const section = page.getByRole('region', { name: 'Suggestions from your chats' });
    await expect(section).toContainText('Off');
    await expect(section).toContainText('It is off.');
    await expect(section.getByRole('listitem')).toHaveCount(0);

    await section.getByRole('button', { name: 'Turn on' }).click();
    await expect(section.getByRole('button', { name: 'Turn off' })).toBeVisible();
    const skill = section.getByRole('listitem', { name: 'Lint before commit' });
    const line = section.getByRole('listitem', { name: 'Small pull requests' });
    await skill.getByText('What the skill would say').click();
    await expect(skill).toContainText('1. Run the linter.');
    await expect(skill).toContainText('From 2 messages you typed in 2 chats.');
    await expect(skill.getByRole('button', { name: 'Draft this skill in a chat' })).toBeVisible();

    await skill.getByRole('button', { name: 'Dismiss' }).click();
    await expect(skill).toHaveCount(0);
    await line.getByRole('button', { name: 'Add to About me' }).click();
    await expect(line).toHaveCount(0);
    await expect(section).toContainText('Nothing to suggest right now.');
    const aboutMe = await page.request.get('/api/about-me');
    expect(await aboutMe.text()).toContain('I prefer small pull requests with one change each.');

    await section.getByRole('button', { name: 'Turn off' }).click();
    await expect(section.getByRole('button', { name: 'Turn on' })).toBeVisible();
  });

  for (const theme of ['apricot', 'aurora'] as const) {
    test(`has no serious axe issues in ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openAnalytics(page);
      await page.evaluate((skin) => (document.documentElement.dataset.skin = skin), theme);
      const found = [];
      for (const tab of ['Overview', 'Spend', 'Insights']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.locator('.an-card').first()).toBeVisible();
        const toggles = page.getByRole('button', { name: 'Show data table' });
        while ((await toggles.count()) > 0) await toggles.first().click();
        found.push(...(await blocking(page, `${theme} ${tab}`)));
      }
      await openCalendar(page);
      found.push(...(await blocking(page, `${theme} calendar`)));
      expect(found).toEqual([]);
    });
  }

  test('picks a custom range with the calendar by mouse', async ({ page }) => {
    await openAnalytics(page);
    const dialog = await openCalendar(page);
    const apply = dialog.getByRole('button', { name: 'Apply' });
    await expect(apply).toBeDisabled();
    await showEarlierMonth(dialog);
    await dayButton(dialog, 5).click();
    await dayButton(dialog, 20).click();
    await expect(apply).toBeEnabled();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
    const rangeButton = page.getByRole('radio', { name: /^Custom: .*–/ });
    await expect(rangeButton).toContainText('5');
    await expect(rangeButton).toContainText('20');
  });

  test('picks a custom range with the calendar by keyboard', async ({ page }) => {
    await openAnalytics(page);
    const dialog = await openCalendar(page);
    await showEarlierMonth(dialog);
    const start = dayButton(dialog, 5);
    await start.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
    const rangeButton = page.getByRole('radio', { name: /^Custom: .*–/ });
    await expect(rangeButton).toContainText('5');
    await expect(rangeButton).toContainText('10');
  });

  test('applies a preset immediately and closes the popover', async ({ page }) => {
    await openAnalytics(page);
    const main = page.getByRole('main', { name: 'Analytics' });
    const dialog = await openCalendar(page);
    await dialog.getByRole('button', { name: 'Last 7 days' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('radio', { name: /^Custom: .*–/ })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Activity' }).locator('.an-sum')).toContainText(
      'turn',
    );
  });

  test('disables future days in the calendar', async ({ page }) => {
    await openAnalytics(page);
    const dialog = await openCalendar(page);
    const future = dialog.locator('.rdp-month').last().locator('.rdp-day_button:disabled');
    await expect(future.first()).toBeVisible();
    await expect(future.first()).toBeDisabled();
  });

  test('Escape closes the calendar and returns focus to Custom', async ({ page }) => {
    await openAnalytics(page);
    await openCalendar(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Choose a custom date range' })).toBeHidden();
    await expect(page.getByRole('radio', { name: /^Custom/ })).toBeFocused();
  });

  test('fits a phone without horizontal page scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openAnalytics(page);
    for (const tab of ['Overview', 'Spend', 'Insights']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.locator('.an-card').first()).toBeVisible();
      const overflow = await page.evaluate(() => {
        const scroller = document.querySelector('.an')!;
        return scroller.scrollWidth - scroller.clientWidth;
      });
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
});

test('arrow keys move onto Custom without opening the calendar', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await openAnalytics(page);
  const dialog = page.getByRole('dialog', { name: 'Choose a custom date range' });
  await page.getByRole('radio', { name: '90 days' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Custom' })).toBeFocused();
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
});

test('starts on 30 days and the calendar opens on those 30 days', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await openAnalytics(page);
  await expect(page.getByRole('radio', { name: '30 days' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const dialog = await openCalendar(page);
  const selected = dialog.locator('.rdp-selected:not(.rdp-outside)');
  await expect(selected.first()).toBeVisible();
  const thisMonth = await selected.count();
  const caption = dialog.locator('.rdp-caption_label');
  const shownMonth = await caption.textContent();
  await dialog.getByRole('button', { name: /previous month/i }).click();
  await expect(caption).not.toHaveText(shownMonth ?? '');
  expect(thisMonth + (await selected.count())).toBe(30);
});

test('is honest about an empty workspace', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await openAnalytics(page);
  const main = page.getByRole('main', { name: 'Analytics' });
  await expect(main.getByText('No turns in this range yet.')).toBeVisible();
  await expect(main.getByRole('region', { name: 'Spark health' })).toContainText(
    'Not enough data yet',
  );
  await page.getByRole('radio', { name: 'Custom' }).click();
  await expect(page.getByRole('dialog', { name: 'Choose a custom date range' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('radio', { name: 'Custom' })).toBeFocused();
});

test('shows skeletons matching the layout on a cold load, then real data', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedAnalytics();
  await page.route('**/analytics/overview*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await openAnalytics(page);
  const main = page.getByRole('main', { name: 'Analytics' });
  const overviewPanel = main.locator('#an-panel');
  await expect(overviewPanel).toHaveAttribute('aria-busy', 'true');
  await expect(overviewPanel.locator('.an-skel-card').first()).toBeVisible();
  await expect(overviewPanel.getByText(/Loading .*…/)).toHaveCount(4);
  await expect(main.getByRole('region', { name: 'Spark health' })).toContainText('of 100', {
    timeout: 15_000,
  });
  await expect(overviewPanel).toHaveAttribute('aria-busy', 'false');
  await expect(overviewPanel.locator('.an-skel-card')).toHaveCount(0);
});
