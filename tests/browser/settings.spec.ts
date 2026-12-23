import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expandSection } from './provider-screen.ts';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { animationsSettled } from './settle.ts';
import { clickSettings } from './command-menu.ts';

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('settings opens from the sidebar and lets a CLI provider sign in again', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  const dialog = page.getByRole('dialog', { name: 'General' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('What should Spark call you?', { exact: true })).toHaveValue(
    'Test User',
  );

  await dialog.getByRole('tab', { name: /AI providers/ }).click();
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  const claude = providers.locator('.pconf[data-prov="claude"]');
  await providers.locator('.ptile[data-prov="claude"]').click();
  await expect(page).toHaveURL(/#\/settings\/providers\/claude$/);
  await expandSection(claude, 'How to connect');
  await claude.getByRole('button', { name: 'Sign in again' }).click();
  const terminal = claude.getByRole('region', { name: 'Terminal' });
  await expect(terminal).toContainText('Sign in to Claude');
  await expect(terminal.locator('.xterm-accessibility')).toContainText('claude auth login', {
    timeout: 15_000,
  });
  await expect(terminal.getByRole('button', { name: 'Run it' })).toBeEnabled();
  await expect(claude.getByRole('tab', { name: 'API key' })).toHaveCount(0);
  await claude.getByRole('button', { name: 'Cancel' }).click();
  await expect(claude.locator('.xterm')).toHaveCount(0);

  await providers.getByRole('tab', { name: 'General' }).click();
  await expect(page).not.toHaveURL(/#\/settings/);
  const cards = page.getByRole('dialog', { name: 'General' }).locator('.tcard');
  await expect(cards).toHaveCount(9);
  const lefts = await cards.evaluateAll((all) =>
    all.map((card) => Math.round(card.getBoundingClientRect().left)),
  );
  expect(new Set(lefts).size).toBe(3);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'General' })).toHaveCount(0);
});

test('the name saves from Spark settings and Spark greets you by first name', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  const spark = page.getByRole('dialog', { name: 'General' });
  await spark.getByLabel('What should Spark call you?', { exact: true }).fill('Ada Moss');
  await expect(spark.locator('.spark-bubble')).toHaveText('Hi Ada');
  await expect(spark.locator('.spark-name')).toHaveAccessibleDescription(
    'Changes save automatically.',
  );
  const profile = page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', {
    name: 'Your profile, Ada Moss',
  });
  await expect(profile).toBeVisible();
  await page.reload();
  await expect(profile).toBeVisible();
});

test('personality and the wait save, each in its own section', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  const spark = page.getByRole('dialog', { name: 'General' });
  await expect(spark.getByRole('tab', { name: 'General' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await expect(spark.getByRole('switch', { name: 'Use Spark workflow' })).toHaveCount(0);
  for (const removed of ['Call me by name', 'Work like a team', 'Critic']) {
    await expect(spark.getByText(removed, { exact: true })).toHaveCount(0);
  }

  const personality = spark.getByRole('radiogroup', { name: 'Personality' });
  await personality.getByRole('radio', { name: 'Just the facts' }).click();
  await expect(personality).toHaveAccessibleDescription('Short answers, no small talk.');

  await expect
    .poll(async () => (await (await page.request.get('/api/setup')).json()).profile)
    .toMatchObject({ personality: 'facts' });

  await expect(spark.getByRole('radiogroup', { name: 'Status companion' })).toHaveCount(0);
  await spark.getByRole('tab', { name: 'Notifications' }).click();
  const notifications = page.getByRole('dialog', { name: 'Notifications' });
  await expect(notifications.getByRole('radiogroup', { name: 'Status companion' })).toBeVisible();
  await notifications.getByRole('tab', { name: 'Chats & autonomy' }).click();
  const chats = page.getByRole('dialog', { name: 'Chats & autonomy' });
  const wait = chats.getByRole('button', {
    name: 'Wait before going on without your answer',
    exact: true,
  });
  const waitMenu = page.getByRole('menu', { name: 'Wait before going on without your answer' });
  await expect(wait).toHaveText('60s');
  await wait.click();
  await expect(waitMenu.getByRole('menuitemradio')).toHaveText([
    '30s',
    '60s',
    '2 min',
    '5 min',
    'Never',
    'Custom',
  ]);
  await expect(waitMenu.getByRole('menuitemradio', { name: '60s' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(wait).toHaveAccessibleDescription('After 60s, Spark goes with the safe option.');
  const savedWait = async () =>
    (await (await page.request.get('/api/setup')).json()).profile.autoContinueSeconds;
  const chooseWait = async (name: string) => {
    await wait.click();
    await waitMenu.getByRole('menuitemradio', { name }).click();
  };
  await chooseWait('Never');
  await expect(wait).toHaveAccessibleDescription('Spark waits for your answer.');
  await expect.poll(savedWait).toBeNull();
  await chooseWait('Custom');
  const custom = chats.getByRole('textbox', { name: 'Custom wait in seconds' });
  await custom.fill('3');
  await custom.press('Enter');
  await expect(custom).toHaveAttribute('aria-invalid', 'true');
  await expect(wait).toHaveAccessibleDescription('Enter a whole number of seconds from 5 to 600.');
  expect(await savedWait()).toBeNull();
  await custom.fill('45');
  await custom.press('Enter');
  await expect(wait).toHaveAccessibleDescription('After 45s, Spark goes with the safe option.');
  await expect.poll(savedWait).toBe(45);
  await page.reload();
  await clickSettings(page);
  await spark.getByRole('tab', { name: 'Chats & autonomy' }).click();
  await expect(wait).toHaveText('Custom');
  await expect(custom).toHaveValue('45');
  await chooseWait('2 min');
  await expect.poll(savedWait).toBe(120);
  await expect(custom).toHaveCount(0);
  const level = chats.getByRole('radiogroup', { name: 'How much Spark does alone' });
  await expect(level.getByRole('radio', { name: 'Full auto → PR' })).toBeChecked();

  await chats.getByRole('tab', { name: 'General' }).click();
  const appearance = page.getByRole('dialog', { name: 'General' });
  await expect(appearance.locator('.tcard').first()).toBeVisible();
  await expect(appearance.getByRole('radiogroup', { name: 'Status companion' })).toHaveCount(0);
  await appearance.getByRole('tab', { name: /Connectors/ }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Connectors' })
      .getByRole('radiogroup', { name: 'When checks still fail in Full auto' }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Close settings' }).click();
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await expect(page.getByRole('button', { name: 'Spark off' })).toHaveCount(0);
});

test('settings shows usage per provider', async ({ page }) => {
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('Count my tokens');
  await input.press('Enter');
  await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible({ timeout: 15_000 });

  await clickSettings(page);
  await page.getByRole('dialog', { name: 'General' }).getByRole('tab', { name: 'Usage' }).click();
  const dialog = page.getByRole('dialog', { name: 'Usage' });
  const claude = dialog.getByRole('listitem', { name: 'Claude' });
  await expect(claude).toContainText('$0.004');
  await expect(claude).toContainText('1 reply · 1.2K tokens (900 in, 300 out)');
  await dialog.getByRole('radio', { name: 'All time' }).click();
  await expect(claude).toContainText('$0.004');
  await dialog.getByRole('button', { name: 'More about Usage' }).click();
  await expect(dialog.getByRole('tooltip')).toContainText('Claude reports its cost');
});

test('provider setting dropdowns return focus to their trigger after a keyboard choice', async ({
  page,
}) => {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  const claude = providers.locator('.pconf[data-prov="claude"]');
  await providers.locator('.ptile[data-prov="claude"]').click();
  await expandSection(claude, 'Defaults for new chats');
  const rows = ['Claude default mode', 'Claude effort'];
  if ((await claude.getByRole('button', { name: 'Claude model' }).count()) > 0) {
    rows.unshift('Claude model');
  }

  for (const row of rows) {
    const trigger = claude.getByRole('button', { name: row });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: row });
    await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const saved = page.waitForResponse(
      (response) => response.url().endsWith('/providers/claude/defaults') && response.ok(),
    );
    await page.keyboard.press('Enter');
    await saved;
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await expect(claude).toBeVisible();
  }
});

test('the Jev screen has no settings of its own', async ({ page }) => {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  await expect(providers.getByRole('region', { name: 'Advisor' })).toContainText('Not set up');
  await providers.locator('.ptile[data-prov="jev"]').click();
  const jev = providers.locator('.pconf[data-prov="jev"]');
  await expect(jev).toBeVisible();
  await expect(providers).not.toContainText('Full auto');
  await expect(jev.getByRole('switch', { name: 'Check changes with Jev' })).toHaveCount(0);
  await expect(
    jev.getByRole('button', { name: 'Wait before going on without your answer', exact: true }),
  ).toHaveCount(0);
});

test('a failed test message makes the provider blob wobble and shows the error', async ({
  page,
}) => {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: /AI providers/ })
    .click();
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  const claude = providers.locator('.pconf[data-prov="claude"]');
  await providers.locator('.ptile[data-prov="claude"]').click();
  await expandSection(claude, 'Test');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/providers/claude/test', async (route) => {
    await held;
    await route.continue();
  });
  await claude.getByRole('button', { name: 'Send test message' }).click();
  await expect(claude.getByRole('button', { name: /^Asking Claude…/ })).toBeVisible();
  await expect(claude.locator('.test-bubble')).toBeVisible();
  answer();
  await expect(claude.getByRole('region', { name: 'Test' })).toContainText(
    'The test message failed',
  );
  await expect(claude.locator('.plogo')).toHaveClass(/test-failed/);
  await expect(claude.locator('.test-bubble')).toHaveCount(0);
  await expect(claude.getByRole('button', { name: 'Send test message' })).toBeVisible();
});

test('context compaction thresholds validate inline and save from Spark settings', async ({
  page,
}) => {
  await page.goto('/');
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Chats & autonomy' })
    .click();
  const spark = page.getByRole('dialog', { name: 'Chats & autonomy' });
  await spark.locator('summary').filter({ hasText: 'Context compaction' }).click();
  const warn = spark.getByRole('textbox', { name: 'Warn at, in percent' });
  const compact = spark.getByRole('textbox', { name: 'Compact automatically at, in percent' });
  const saved = () =>
    page.waitForResponse((response) => response.url().endsWith('/api/profile') && response.ok());
  const profile = async () => (await (await page.request.get('/api/setup')).json()).profile;

  await expect(warn).toHaveValue('60');
  await expect(compact).toHaveValue('80');
  await expect(warn).toHaveAccessibleDescription('The context ring turns amber.');

  await warn.fill('78');
  await expect(warn).toHaveAttribute('aria-invalid', 'true');
  await expect(warn).toHaveAccessibleDescription(
    'Warn at least 5 points below the compaction point.',
  );
  await warn.fill('20');
  await expect(warn).toHaveAccessibleDescription('Warn at a value from 30% to 90%.');
  let save = saved();
  await warn.fill('65');
  await warn.press('Enter');
  await save;
  await expect(warn).not.toHaveAttribute('aria-invalid');
  await expect(warn).toHaveAccessibleDescription('The context ring turns amber.');

  await compact.fill('96');
  await expect(compact).toHaveAccessibleDescription('Compact at a value from 40% to 95%.');
  save = saved();
  await compact.fill('90');
  await compact.blur();
  await save;
  await expect(compact).toHaveAccessibleDescription('Asks again at 95% if you keep going.');

  const toggle = spark.getByRole('switch', { name: 'Compact automatically at' });
  save = saved();
  await toggle.click();
  await save;
  await expect(toggle).not.toBeChecked();
  await expect(compact).toBeHidden();
  await expect(toggle).toHaveAccessibleDescription('Off. Spark offers the card at 90% instead.');
  const atBreak = spark.getByRole('switch', { name: 'Compact at a natural break' });
  await expect(atBreak).toBeChecked();
  await expect(atBreak).toHaveAccessibleDescription(
    'From 65%, Spark asks with the card after a completed plan or an opened PR, even with a warm cache.',
  );
  save = saved();
  await atBreak.click();
  await save;
  await expect(atBreak).not.toBeChecked();
  await expect(atBreak).toHaveAccessibleDescription(
    'Finishing a plan or opening a PR won’t trigger compaction.',
  );
  const idle = spark.getByRole('switch', { name: 'Compact idle conversations' });
  await expect(idle).toBeChecked();
  await expect(idle).toHaveAccessibleDescription(
    'Chats wait until automatic compaction is on. Terminal sessions still compact.',
  );
  save = saved();
  await idle.click();
  await save;
  await expect(idle).not.toBeChecked();
  await expect(idle).toHaveAccessibleDescription(
    'Claude never compacts an idle chat or Terminal session.',
  );
  const cold = spark.getByRole('switch', { name: 'Compact when the prompt cache has expired' });
  await expect(cold).toBeChecked();
  await expect(cold).toHaveAccessibleDescription(
    'Spark asks with a card before your next message.',
  );
  save = saved();
  await cold.click();
  await save;
  await expect(cold).not.toBeChecked();
  await expect(cold).toHaveAccessibleDescription('Cache expiry alone won’t trigger compaction.');
  expect(await profile()).toMatchObject({
    compactWarnPercent: 65,
    compactAtPercent: 90,
    autoCompact: false,
    compactAtBreak: false,
    compactIdleConversations: false,
    compactColdCache: false,
  });
});

test('a provider link opens its screen, Escape steps back to the tiles, then closes', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'], jev: true });
  await page.goto('/#/settings/providers/codex');
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  const codex = providers.getByRole('region', { name: 'Codex' });
  await expect(codex.getByRole('tab', { name: 'Local CLI' })).toBeVisible();
  await expect(codex.getByRole('button', { name: 'Back to AI providers' })).toBeFocused();
  await animationsSettled(page);
  const screen = await new AxeBuilder({ page })
    .include('.pconf')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(screen.violations).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(codex).toHaveCount(0);
  await expect(providers.locator('.ptile[data-prov="codex"]')).toBeFocused();
  await expect(page).toHaveURL(/#\/settings\/providers$/);
  await expect(
    providers.getByRole('button', { name: 'Claude Connected · Local CLI', exact: true }),
  ).toBeVisible();
  await animationsSettled(page);
  const tiles = await new AxeBuilder({ page })
    .include('.ptiles-view')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(tiles.violations).toEqual([]);

  await providers.locator('.ptile[data-prov="claude"]').click();
  const claude = providers.getByRole('region', { name: 'Claude' });
  for (const name of ['How to connect', 'Test', 'Defaults for new chats', 'Danger zone']) {
    const toggle = claude.getByRole('button', { name: new RegExp(`^${name}`) });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  }
  await expect(claude.getByRole('button', { name: /^Test/ })).toContainText('Not sent yet');
  await expandSection(claude, 'Danger zone');
  await expandSection(claude, 'Defaults for new chats');
  await animationsSettled(page);
  const connected = await new AxeBuilder({ page })
    .include('.pconf')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(connected.violations).toEqual([]);
  await claude.getByRole('button', { name: 'Done' }).click();
  await expect(providers.locator('.ptile[data-prov="claude"]')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(providers).toHaveCount(0);
  await expect(page).not.toHaveURL(/#\/settings/);
});

test('disconnecting a CLI provider waits 10 seconds for Undo @packaged', async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'] });
  await page.goto('/#/settings/providers/codex');
  const codex = page.getByRole('dialog', { name: 'AI providers' }).getByRole('region', {
    name: 'Codex',
  });
  await expandSection(codex, 'Danger zone');
  const hold = codex.getByRole('button', { name: 'Hold to disconnect Codex' });
  await expect(hold).toHaveAccessibleDescription(
    'Spark stops using Codex. Your CLI login stays. You get 10 seconds to undo.',
  );
  await hold.focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(300);
  await page.keyboard.up(' ');
  await expect(codex).toContainText('Released early. Nothing happened.');

  await page.keyboard.down(' ');
  const grace = page.locator('.toast.grace');
  await expect(grace).toContainText('Disconnecting Codex…', { timeout: 5_000 });
  await page.keyboard.up(' ');
  await page.keyboard.press('Escape');
  await expect(grace).toHaveCount(0);
  await expect(codex).toContainText('Connected · Local CLI');

  await hold.focus();
  await page.keyboard.down(' ');
  await expect(grace).toBeVisible({ timeout: 5_000 });
  await page.keyboard.up(' ');
  await expect(codex.getByRole('tab', { name: 'API key' })).toBeVisible({ timeout: 15_000 });
  await expect(codex).toContainText('Not set up');
});

test('Appearance follows the system, pairs tints and explains Increase contrast', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await clickSettings(page);
  await page.getByRole('tab', { name: 'General' }).click();
  const appearance = page.getByRole('dialog', { name: 'General' });
  const modes = appearance.getByRole('radiogroup', { name: 'Color mode' });
  await expect(modes.getByRole('radio', { name: 'Automatic' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(modes).toHaveAccessibleDescription(
    "Automatic follows your system. It's light right now.",
  );
  await appearance.getByRole('radio', { name: 'Sage · Loam' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'sage');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'loam');
  await expect(modes).toHaveAccessibleDescription(
    "Automatic follows your system. It's dark right now.",
  );
  await page.screenshot({ path: 'test-results/appearance/settings-dark.png' });

  const contrast = appearance.getByRole('radiogroup', { name: 'Increase contrast' });
  await expect(contrast.getByRole('radio', { name: 'Follow system' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'contrast-dark');
  await expect(contrast).toHaveAccessibleDescription(/On because Increase contrast is on/);
  await page.screenshot({ path: 'test-results/appearance/settings-contrast-dark.png' });
  await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference' });
  await contrast.getByRole('radio', { name: 'Always' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'contrast');
  await expect(contrast).toHaveAccessibleDescription('Always uses the high-contrast set.');
  await page.screenshot({ path: 'test-results/appearance/settings-contrast-light.png' });
  const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(blocking.map((violation) => violation.id)).toEqual([]);
});
