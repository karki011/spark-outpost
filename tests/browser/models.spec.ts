import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ModelCardsResponse } from '../../packages/contracts/src/model-cards.ts';
import { resetTestDatabase } from './database.ts';
import { modelRow, openModels } from './models-screen.ts';
import { asPairedPhone } from './paired-phone.ts';
import {
  expectInsideViewport,
  expectNoSidewaysScroll,
  openSettings,
  openTouch,
} from './responsive-kit.ts';

const BEFORE_HAIKU_RETIRES = new Date('2026-09-29T12:00:00Z');

type ListsChecked = Record<string, string | null>;

async function checkedToday(page: Page, lists: ListsChecked = {}, connected = true) {
  await page.route('**/api/model-cards', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as ModelCardsResponse;
    for (const provider of body.providers) {
      const id = provider.provider.provider;
      if (id in lists) provider.modelsCheckedAt = lists[id]!;
      if (!connected) provider.connected = false;
      for (const view of provider.models) {
        Object.assign(view.staleness, {
          checkedDaysAgo: 0,
          checkStale: false,
          factsExpired: false,
        });
      }
    }
    await route.fulfill({ response, json: body });
  });
}

const REFRESH = /\/api\/providers\/(\w+)\/capabilities\?refresh=1$/;

async function answerChecks(page: Page, lists: ListsChecked, failing: string[] = []) {
  const asked: string[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(REFRESH, async (route) => {
    const provider = REFRESH.exec(route.request().url())![1]!;
    asked.push(provider);
    await held;
    if (failing.includes(provider)) return route.fulfill({ status: 500, json: { error: 'no' } });
    lists[provider] = new Date().toISOString();
    await route.fulfill({
      response: await route.fetch({ url: route.request().url().replace(/\?.*$/, '') }),
    });
  });
  return { asked, release };
}

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
  await checkedToday(page);
});

const detailsOf = async (scope: Locator, button: Locator) =>
  scope.locator(`[id="${await button.getAttribute('aria-controls')}"]`);

const tagsOf = (row: Locator) => row.locator('.mc-model .mc-tag');

const slotTagsOf = (row: Locator) => row.locator('.mc-tag.slot');

const rowNames = (scope: Locator) => scope.locator('.mc-row .mc-name').allTextContents();

const slotPicker = (scope: Locator, tier: string) =>
  scope
    .getByRole('group', { name: 'Delegated work' })
    .getByRole('button', { name: `${tier} model` });

async function chooseSlot(page: Page, scope: Locator, tier: string, choice: string) {
  const picker = slotPicker(scope, tier);
  await picker.click();
  await page
    .getByRole('menu', { name: `${tier} model` })
    .getByRole('menuitemradio', { name: choice, exact: true })
    .click();
  return picker;
}

test('Models is one short list per provider and a row opens for the details', async ({ page }) => {
  await page.clock.setFixedTime(BEFORE_HAIKU_RETIRES);
  const dialog = await openModels(page);
  const chips = dialog.getByRole('radiogroup', { name: 'Show models from' });
  await expect(chips.getByRole('radio', { name: /^All/ })).toBeChecked();
  const claude = dialog.getByRole('region', { name: 'Claude' });
  const codex = dialog.getByRole('region', { name: 'Codex' });
  await expect(dialog.getByRole('region', { name: 'Z.ai (GLM)' })).toContainText('not connected');
  await expect(claude.getByText('Asks before edits and commands · resumes chats')).toBeHidden();
  await expect(claude.getByText('No OS sandbox')).toBeHidden();
  await claude.getByText('About Claude').click();
  await expect(claude.getByText('Asks before edits and commands · resumes chats')).toBeVisible();
  await expect(claude.getByText(/^No OS sandbox/)).toBeVisible();
  await expect(claude.getByText('Do mode')).toBeVisible();

  await expect(claude.getByRole('table')).toHaveCount(0);
  const list = claude.getByRole('list', { name: 'Claude models', exact: true });
  await expect(list.locator('.mc-name')).toHaveText(['Sonnet 5', 'Opus 5.5', 'Haiku 4.5']);

  const sonnet = modelRow(list, /^Sonnet 5$/);
  const details = sonnet.getByRole('button', { name: /^Sonnet 5 / });
  await expect(sonnet.locator('.mc-purpose')).toHaveText('Everyday coding and agentic tool use');
  await expect(sonnet.locator('.mc-price')).toHaveText('In $2 · Out $10 per 1M tokens');
  await expect(tagsOf(sonnet)).toHaveText(['Medium work']);
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  const measured = list.getByRole('table', { name: 'Measured on our benchmark' });
  await expect(measured).toBeHidden();
  await details.focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  const opened = await detailsOf(list, details);
  const facts = opened.locator('.mc-facts');
  await expect(facts.getByText('Mid', { exact: true })).toBeVisible();
  await expect(facts).toContainText('$2 in · $0.2 cached · $10 out per million tokens');
  await expect(facts).toContainText(/1M · \d+K max output/);
  await expect(facts).toContainText('Speedfast');
  await expect(facts).toContainText(/Effortlow–max \(default \w+\)/);
  await expect(facts).toContainText('Knowledge2026-01');
  await expect(facts).toContainText('Retires 2027-06-30');
  await expect(facts).toContainText(/\d+\/\d+ passed Best at .+, \$[\d.]+ mean/);
  await expect(measured).toContainText('fix alone · medium');
  await expect(opened.getByRole('heading', { name: 'Good at' })).toBeVisible();
  await expect(opened.getByRole('link').first()).toHaveAttribute('href', /^https:/);
  await expect(opened).toContainText(/checked \d{4}-\d{2}-\d{2}/);
  await page.keyboard.press('Enter');
  await expect(measured).toBeHidden();

  await expect(tagsOf(modelRow(list, 'Opus 5.5'))).toHaveText(['default', 'Heavy work']);
  await expect(tagsOf(modelRow(list, 'Haiku 4.5'))).toHaveText(['Retiring Oct 15']);

  const notOffered = claude.locator('details').filter({ hasText: 'Not offered (6)' });
  const hidden = claude.getByRole('list', { name: 'Claude models not offered' });
  await expect(hidden).toBeHidden();
  await notOffered.getByText('Not offered (6)').focus();
  await page.keyboard.press('Enter');
  await expect(hidden.locator('.mc-name')).toHaveText([
    'Haiku 5.5',
    'Sonnet 5.5',
    'Sonnet 5.6',
    'Opus 5.6',
    'Fable 5.1',
    'Fable 5.2',
  ]);
  const fable = modelRow(hidden, 'Fable 5.1');
  await expect(tagsOf(fable)).toHaveText(['not offered']);
  const fableDetails = fable.getByRole('button', { name: /^Fable/ });
  await fableDetails.click();
  const fableOpened = await detailsOf(hidden, fableDetails);
  await expect(fableOpened).toContainText('Not benchmarked');
  await expect(fableOpened.locator('.mc-facts')).toContainText('SizeFrontier');

  const codexList = codex.getByRole('list', { name: 'Codex models', exact: true });
  const sol = modelRow(codexList, /^GPT-6 Sol$/);
  const solDetails = sol.getByRole('button', { name: /^GPT-6 Sol/ });
  await expect(tagsOf(sol)).toHaveText(['default', 'Medium work']);
  await solDetails.focus();
  await page.keyboard.press('Enter');
  const solOpened = await detailsOf(codexList, solDetails);
  await expect(solOpened.getByRole('table')).toContainText('anecdotal');
  const summary = solOpened.getByText('What Jev reads');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(solOpened.locator('.mc-more code')).toHaveText(
    /^GPT-6 Sol: mid tier, fast, \$2\/\$10 per M/,
  );
  await expect(solOpened.locator('.mc-more')).toContainText('of 160 characters');
});

test('Delegated work has a slot for light, medium and heavy work, and a choice is kept', async ({
  page,
}) => {
  const dialog = await openModels(page);
  const claude = dialog.getByRole('region', { name: 'Claude' });
  const panel = claude.getByRole('group', { name: 'Delegated work' });
  await expect(panel).toContainText(
    'When a chat’s agent hands part of a job to a sub-agent, it picks one of these by how hard the part is.',
  );
  await expect(panel.locator('.mc-slot-name')).toHaveText(['Light', 'Medium', 'Heavy']);
  await expect(panel.locator('.mc-slot-use')).toHaveText([
    'Searching, listing and running checks',
    'Routine edits with the decisions already made',
    'Hard problems and the final review',
  ]);
  await expect(slotPicker(claude, 'Light')).toHaveText('Chat’s model');
  await expect(slotPicker(claude, 'Medium')).toHaveText('Suggested: Sonnet 5');
  await expect(slotPicker(claude, 'Heavy')).toHaveText('Suggested: Opus 5.5');
  await expect(panel.getByRole('button', { name: 'Reset to suggested' })).toHaveCount(0);
  const list = claude.getByRole('list', { name: 'Claude models', exact: true });
  await expect(slotTagsOf(modelRow(list, /^Sonnet 5$/))).toHaveText(['Medium work']);

  const medium = slotPicker(claude, 'Medium');
  await medium.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Medium model' });
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    'Suggested: Sonnet 5',
    'Sonnet 5',
    'Opus 5.5',
  ]);
  await expect(menu.getByRole('menuitemradio', { name: 'Suggested: Sonnet 5' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/delegation-tiers/claude') &&
      response.request().method() === 'PUT',
  );
  await page.keyboard.press('Enter');
  expect((await saved).ok()).toBe(true);
  await expect(medium).toHaveText('Opus 5.5');
  await expect(medium).toBeFocused();
  await expect(slotTagsOf(modelRow(list, 'Opus 5.5'))).toHaveText(['Medium work', 'Heavy work']);
  await expect(slotTagsOf(modelRow(list, /^Sonnet 5$/))).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Reset to suggested' })).toBeVisible();

  await page.reload();
  const again = (await openModels(page)).getByRole('region', { name: 'Claude' });
  await expect(slotPicker(again, 'Medium')).toHaveText('Opus 5.5');
  await expect(slotPicker(again, 'Heavy')).toHaveText('Suggested: Opus 5.5');
  await expect(
    slotTagsOf(
      modelRow(again.getByRole('list', { name: 'Claude models', exact: true }), 'Opus 5.5'),
    ),
  ).toHaveText(['Medium work', 'Heavy work']);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  await expect(slotPicker(codex, 'Medium')).toHaveText('Suggested: GPT-6 Sol');
});

test('Reset to suggested puts every slot back and leaves', async ({ page }) => {
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  const panel = codex.getByRole('group', { name: 'Delegated work' });
  const list = codex.getByRole('list', { name: 'Codex models', exact: true });
  await chooseSlot(page, codex, 'Light', 'GPT-6 Sol');
  await expect(slotPicker(codex, 'Light')).toHaveText('GPT-6 Sol');
  await chooseSlot(page, codex, 'Heavy', 'GPT-6 Astra');
  await expect(slotPicker(codex, 'Heavy')).toHaveText('GPT-6 Astra');
  await expect(slotTagsOf(modelRow(list, /^GPT-6 Astra$/))).toHaveText(['Heavy work']);
  await expect(slotTagsOf(modelRow(list, /^GPT-6 Luna$/))).toHaveCount(0);

  const reset = panel.getByRole('button', { name: 'Reset to suggested' });
  await reset.focus();
  await page.keyboard.press('Enter');
  await expect(reset).toHaveCount(0);
  await expect(slotPicker(codex, 'Light')).toHaveText('Suggested: GPT-6 Luna');
  await expect(slotPicker(codex, 'Light')).toBeFocused();
  await expect(slotPicker(codex, 'Medium')).toHaveText('Suggested: GPT-6 Sol');
  await expect(slotPicker(codex, 'Heavy')).toHaveText('Chat’s model');
  await expect(slotTagsOf(modelRow(list, /^GPT-6 Luna$/))).toHaveText(['Light work']);
  await expect(slotTagsOf(modelRow(list, /^GPT-6 Astra$/))).toHaveCount(0);

  await page.reload();
  const again = (await openModels(page)).getByRole('region', { name: 'Codex' });
  await expect(slotPicker(again, 'Light')).toHaveText('Suggested: GPT-6 Luna');
  await expect(slotPicker(again, 'Heavy')).toHaveText('Chat’s model');
  await expect(again.getByRole('button', { name: 'Reset to suggested' })).toHaveCount(0);
});

test('a slot that can’t be saved says why and keeps its model and focus', async ({ page }) => {
  await page.route('**/api/delegation-tiers/claude', (route) =>
    route.fulfill({ status: 400, json: { error: 'That model can’t be used for delegated work.' } }),
  );
  const dialog = await openModels(page);
  const claude = dialog.getByRole('region', { name: 'Claude' });
  const picker = await chooseSlot(page, claude, 'Light', 'Sonnet 5');
  await expect(claude.getByRole('alert')).toHaveText(
    'That model can’t be used for delegated work.',
  );
  await expect(picker).toHaveText('Chat’s model');
  await expect(picker).toBeFocused();
});

test('an agent that can’t pick a model says so, and a paired device only reads the slots', async ({
  page,
}) => {
  const dialog = await openModels(page);
  await dialog.getByRole('radio', { name: /^Z\.ai/ }).click();
  const zai = dialog.getByRole('region', { name: 'Z.ai (GLM)' });
  await expect(zai.getByRole('group', { name: 'Delegated work' })).toContainText(
    'Connect Z.ai (GLM) to choose models for delegated work.',
  );

  await page.route('**/api/model-cards', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as ModelCardsResponse;
    const codex = body.providers.find((view) => view.provider.provider === 'codex')!;
    codex.delegation.options = [];
    await route.fulfill({ response, json: body });
  });
  await asPairedPhone(page);
  await page.reload();
  const again = await openModels(page);
  await again.getByRole('radio', { name: /^All/ }).click();
  const codex = again
    .getByRole('region', { name: 'Codex' })
    .getByRole('group', { name: 'Delegated work' });
  await expect(codex).toContainText(
    'This agent can’t choose a model for delegated work, so workers run on the chat’s model.',
  );
  await expect(codex.locator('.mc-slot')).toHaveCount(0);
  const claude = again
    .getByRole('region', { name: 'Claude' })
    .getByRole('group', { name: 'Delegated work' });
  await expect(claude.locator('.mc-slot-value')).toHaveText([
    'Chat’s model',
    'Suggested: Sonnet 5',
    'Suggested: Opus 5.5',
  ]);
  await expect(claude.getByRole('button')).toHaveCount(0);
  await expect(claude).toContainText('Change these on your Mac.');
});

test('a model the agent offers without a card is a row marked No details yet', async ({ page }) => {
  await page.route('**/api/model-cards', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as ModelCardsResponse;
    const codex = body.providers.find((view) => view.provider.provider === 'codex')!;
    codex.uncardedModels = [{ id: 'gpt-7-nova', label: 'GPT-7 Nova' }];
    await route.fulfill({ response, json: body });
  });
  const dialog = await openModels(page);
  const codex = dialog.getByRole('region', { name: 'Codex' });
  await expect(
    dialog.getByRole('radiogroup').getByRole('radio', { name: /^Codex\s*12 models$/ }),
  ).toBeVisible();
  await expect(codex.getByRole('heading', { name: 'No card yet' })).toBeVisible();
  const nova = modelRow(
    codex.getByRole('list', { name: 'Codex models with no card yet' }),
    'GPT-7 Nova',
  );
  await expect(nova).toHaveText('GPT-7 NovaNo details yetAdd');
  await expect(nova.getByRole('button', { name: 'Add GPT-7 Nova' })).toBeVisible();
  await expect(codex.getByRole('note')).toContainText('No card for GPT-7 Nova');
});

test('nothing on the Models tab scrolls sideways at 1280 by 800', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const dialog = await openModels(page);
  const claude = dialog.getByRole('region', { name: 'Claude' });
  await claude.getByText('Not offered (6)').click();
  await claude.getByRole('button', { name: /^Sonnet 5 / }).click();
  await expect(claude.locator('.mc-facts').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  const wide = await dialog.evaluate((node) =>
    [node, ...node.querySelectorAll('*')]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .filter((element) => getComputedStyle(element).overflowX !== 'visible')
      .filter((element) => !element.classList.contains('sr-only'))
      .map((element) => element.className),
  );
  expect(wide).toEqual([]);
});

test('at 375px the list and the slots fit the screen and nothing scrolls sideways', async ({
  browser,
}) => {
  const page = await openTouch(browser, { width: 375, height: 812 }, 'chats', checkedToday);
  const settings = await openSettings(page, true);
  await settings.getByRole('button', { name: 'Settings sections' }).tap();
  await page.getByRole('tab', { name: 'AI providers' }).click();
  await page.getByRole('radio', { name: 'Models' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI providers' });
  const claude = dialog.getByRole('region', { name: 'Claude' });
  const list = claude.getByRole('list', { name: 'Claude models', exact: true });
  await expect(list).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await list.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

  const heavy = slotPicker(claude, 'Heavy');
  await heavy.scrollIntoViewIfNeeded();
  await expectInsideViewport(page, heavy);
  expect((await heavy.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const sonnet = list.getByRole('button', { name: /^Sonnet 5 / });
  await sonnet.click();
  const facts = (await detailsOf(list, sonnet)).locator('.mc-facts');
  await expect(facts).toBeVisible();
  await expectInsideViewport(page, sonnet);
  await expectInsideViewport(page, sonnet.locator('.mc-price'));
  await expectInsideViewport(page, facts);
  await expectNoSidewaysScroll(page);
  await page.context().close();
});

test('provider chips filter the cards, work from the keyboard and are remembered', async ({
  page,
}) => {
  const dialog = await openModels(page);
  const chips = dialog.getByRole('radiogroup', { name: 'Show models from' });
  const regions = dialog.getByRole('region');
  await expect(regions).toHaveCount(3);
  await expect(chips.getByRole('radio', { name: /^Claude\s*9 models$/ })).toBeVisible();

  await chips.getByRole('radio', { name: /^Codex/ }).click();
  await expect(chips.getByRole('radio', { name: /^Codex/ })).toBeChecked();
  await expect(regions).toHaveCount(1);
  await expect(dialog.getByRole('region', { name: 'Codex' })).toBeVisible();

  await page.keyboard.press('ArrowRight');
  const zai = chips.getByRole('radio', { name: /^Z\.ai/ });
  await expect(zai).toBeChecked();
  await expect(zai).toBeFocused();
  await expect(dialog.getByRole('region', { name: 'Z.ai (GLM)' })).toBeVisible();
  await expect(regions).toHaveCount(1);

  const codex = dialog.getByRole('region', { name: 'Codex' });
  await page.keyboard.press('ArrowLeft');
  await expect(codex).toBeVisible();
  expect((await rowNames(codex)).slice(0, 3)).toEqual(['GPT-6 Luna', 'GPT-6 Sol', 'GPT-6 Astra']);

  await page.reload();
  const again = await openModels(page);
  const againChips = again.getByRole('radiogroup', { name: 'Show models from' });
  await expect(againChips.getByRole('radio', { name: /^Codex/ })).toBeChecked();
  await expect(again.getByRole('region')).toHaveCount(1);
  await againChips.getByRole('radio', { name: /^Codex/ }).focus();
  await page.keyboard.press('Home');
  await expect(againChips.getByRole('radio', { name: /^All/ })).toBeChecked();
  await expect(again.getByRole('region')).toHaveCount(3);
});

test('there is no frontier switch, and the Jev screen has no switch to check changes', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], jev: true });
  const dialog = await openModels(page);
  await expect(dialog.getByRole('switch', { name: /Allow frontier models/ })).toHaveCount(0);

  await dialog.getByRole('radio', { name: 'Providers' }).click();
  const providers = page.getByRole('dialog', { name: 'AI providers' });
  await providers.locator('.ptile[data-prov="jev"]').click();
  await expect(providers.locator('.pconf[data-prov="jev"]')).toBeVisible();
  await expect(providers.getByRole('switch', { name: 'Check changes with Jev' })).toHaveCount(0);
});

test('Check for new models asks each connected agent and shows when its list was checked', async ({
  page,
}) => {
  const lists: ListsChecked = {
    claude: null,
    codex: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  };
  await checkedToday(page, lists);
  const checks = await answerChecks(page, lists);
  const dialog = await openModels(page);
  const claude = dialog.getByRole('region', { name: 'Claude' });
  const codex = dialog.getByRole('region', { name: 'Codex' });
  await expect(claude.getByText('Model list not checked yet')).toBeVisible();
  await expect(codex.getByText('Model list checked 3 h ago')).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Z.ai (GLM)' })).not.toContainText('Model list');

  await dialog.getByRole('button', { name: 'Check for new models' }).focus();
  await page.keyboard.press('Enter');
  const busy = dialog.getByRole('button', { name: 'Checking…' });
  await expect(busy).toBeDisabled();
  await expect(busy).toBeFocused();
  await expect.poll(() => checks.asked.toSorted()).toEqual(['claude', 'codex']);
  checks.release();
  await expect(dialog.getByRole('status')).toHaveText('Model lists are up to date.');
  await expect(dialog.getByRole('button', { name: 'Check for new models' })).toBeFocused();
  await expect(claude.getByText('Model list checked just now')).toBeVisible();
  await expect(codex.getByText('Model list checked just now')).toBeVisible();
});

test('an agent that can’t be checked is named and the others still update', async ({ page }) => {
  const lists: ListsChecked = { claude: null, codex: null };
  await checkedToday(page, lists);
  const checks = await answerChecks(page, lists, ['codex']);
  checks.release();
  const dialog = await openModels(page);
  await dialog.getByRole('button', { name: 'Check for new models' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Couldn’t check Codex. Try again.');
  await expect(
    dialog.getByRole('region', { name: 'Claude' }).getByText('Model list checked just now'),
  ).toBeVisible();
  await expect(
    dialog.getByRole('region', { name: 'Codex' }).getByText('Model list not checked yet'),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('with no agent connected there is no Check for new models button', async ({ page }) => {
  await checkedToday(page, {}, false);
  const dialog = await openModels(page);
  await expect(dialog.getByRole('region', { name: 'Claude' })).toContainText('not connected');
  await expect(dialog.getByRole('button', { name: 'Check for new models' })).toHaveCount(0);
});
