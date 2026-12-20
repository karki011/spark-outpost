import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  REMOTE_SPARK_ICON_SIZE,
  type RemoteSpark,
  type RemoteSparkList,
} from '../../packages/contracts/src/remote-sparks.ts';
import { openTestDb } from './database.ts';
import { asPairedPhone } from './paired-phone.ts';
import {
  PHONE_ADDRESS,
  asPhone,
  denyWaitingPhones,
  expand,
  openPhone,
  resetPhone,
  NARROW,
  setFakeTailscale,
  startPairing,
  turnOn,
  WIDE,
} from './phone-support.ts';
import { openDestination } from './command-menu.ts';

const STUDIO = 'studio.tail1234.ts.net';
const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe.configure({ timeout: 120_000 });

async function forgetSavedSparks(): Promise<void> {
  const db = openTestDb();
  try {
    await db.query('TRUNCATE remote_sparks, local_spark');
  } finally {
    await db.end();
  }
}

type Seen = Pick<RemoteSpark, 'status' | 'needsYou'>;

async function asMacApp(page: Page, seen: Record<string, Seen> = {}): Promise<void> {
  await page.route('**/api/remote-sparks', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    try {
      const response = await route.fetch();
      const list = (await response.json()) as RemoteSparkList;
      const sparks = list.sparks.map((spark) => ({ ...spark, ...seen[spark.name] }));
      await route.fulfill({ response, json: { ...list, sparks, available: true } });
    } catch {
      await route.abort().catch(() => undefined);
    }
  });
}

test.beforeEach(async ({ page }) => {
  await resetPhone();
  await forgetSavedSparks();
  await denyWaitingPhones(page);
  await page.setViewportSize(WIDE);
});

test.afterAll(() => {
  setFakeTailscale(null);
});

test('another computer’s Spark is added, listed, renamed and removed', async ({ page }) => {
  await asMacApp(page);
  const main = await openPhone(page);
  await expand(main, 'Other computers');
  const card = main.getByRole('region', { name: 'Other computers' });
  await expect(card.getByText('No other computer is saved yet.')).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Camps' }).getByRole('button', { name: /^This computer/ }),
  ).toHaveCount(0);

  const add = card.getByRole('button', { name: 'Add a computer' });
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Add a computer' });
  const address = dialog.getByLabel('Pairing link or address');
  await expect(address).toBeFocused();

  await address.fill(`http://${STUDIO}`);
  await expect(dialog.getByText('The address must start with https://.')).toBeVisible();
  await address.fill('https://203.0.113.7');
  await expect(dialog.getByText(/That is not an address Spark can reach\./)).toBeVisible();

  await address.fill(`https://${STUDIO}/#code=ABCD-EFGH-JKLM`);
  await expect(
    dialog.getByText(/Remote control → Devices → start pairing → Copy pairing link/),
  ).toBeVisible();
  await expect(dialog.getByText(`Pairing link for ${STUDIO}. No code to type.`)).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.rs-dialog')
    .analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByLabel('Name').fill('Studio Mac');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();

  const row = card.getByRole('listitem').filter({ hasText: 'Studio Mac' });
  await expect(row.getByText('Not paired yet')).toBeVisible();
  await expect(row.getByText(STUDIO)).toBeVisible();
  await expect(row.getByRole('button', { name: 'Open Studio Mac' })).toBeVisible();

  await add.click();
  await address.fill(STUDIO);
  await dialog.getByLabel('Name').fill('Studio again');
  await dialog.getByRole('button', { name: 'Add a computer' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('That computer is already in your list.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();

  await row.getByRole('button', { name: 'Actions for Studio Mac' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('New name for Studio Mac').fill('Garage Mac');
  await page.keyboard.press('Enter');
  const renamed = card.getByRole('listitem').filter({ hasText: 'Garage Mac' });
  await expect(renamed).toBeVisible();

  await renamed.getByRole('button', { name: 'Actions for Garage Mac' }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove Garage Mac?' });
  await expect(
    confirm.getByText(
      'Removing deletes this computer’s saved sign-in for Garage Mac. Spark also asks Garage Mac to end this computer’s access. If that computer is asleep or offline, revoke this computer there.',
    ),
  ).toBeVisible();
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(card.getByText('No other computer is saved yet.')).toBeVisible();
});

test('saved Sparks show their status, what waits there, and open from their row', async ({
  page,
}) => {
  await asMacApp(page, {
    'Studio Mac': { status: 'online', needsYou: 2 },
    'Attic Mac': { status: 'offline', needsYou: 0 },
  });
  const opened: string[] = [];
  const places: unknown[] = [];
  await page.route('**/api/remote-sparks/*/open', async (route) => {
    opened.push(new URL(route.request().url()).pathname);
    places.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  const main = await openPhone(page);
  await expand(main, 'Other computers');
  const card = main.getByRole('region', { name: 'Other computers' });
  const dialog = page.getByRole('dialog', { name: 'Add a computer' });
  for (const [name, host] of [
    ['Studio Mac', STUDIO],
    ['Attic Mac', 'attic.tail1234.ts.net'],
  ] as const) {
    await card.getByRole('button', { name: 'Add a computer' }).click();
    await dialog.getByLabel('Pairing link or address').fill(host);
    await dialog.getByLabel('Name').fill(name);
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  }

  const studio = card.getByRole('listitem').filter({ hasText: 'Studio Mac' });
  await expect(studio.getByText('Online')).toBeVisible();
  await expect(studio.getByText('2 waiting')).toBeVisible();
  const attic = card.getByRole('listitem').filter({ hasText: 'Attic Mac' });
  await expect(attic.getByText('Offline')).toBeVisible();
  await expect(attic.getByText(/waiting$/)).toHaveCount(0);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.rs-list')
    .analyze();
  expect(axe.violations).toEqual([]);

  await studio.getByRole('button', { name: 'Open Studio Mac' }).click();
  await expect.poll(() => opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^\/api\/remote-sparks\/[0-9a-f-]{36}\/open$/);
  await studio.getByRole('button', { name: 'Actions for Studio Mac' }).click();
  await page.getByRole('menuitem', { name: 'Open in new window' }).click();
  await expect.poll(() => opened).toHaveLength(2);

  const profile = page.locator('.rail .nav-user');
  await profile.click();
  const sidebar = page.getByRole('dialog', { name: 'Profile' });
  const switcher = sidebar.getByRole('button', {
    name: 'This computer. 2 requests waiting on other computers',
  });
  await expect(switcher).toBeInViewport();
  await switcher.click();
  const menu = page.getByRole('menu', { name: 'Computers' });
  await expect(menu.getByRole('menuitemradio', { name: /This computer/ })).toBeChecked();
  await expect(menu.getByRole('menuitem', { name: /Studio Mac/ })).toContainText('Online');
  await expect(menu.getByRole('menuitem', { name: /Studio Mac/ })).toContainText('2 waiting');
  await expect(menu.getByRole('menuitem', { name: /Attic Mac/ })).toContainText('Offline');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(switcher).toBeFocused();

  await switcher.click();
  await menu.getByRole('menuitem', { name: /Attic Mac/ }).click();
  await expect.poll(() => opened).toHaveLength(3);
  await expect(menu).toBeHidden();
  expect(places).toEqual([{ place: 'here' }, { place: 'window' }, { place: 'here' }]);
});

test('a computer that is still connecting says what it waits for at every width', async ({
  page,
}) => {
  await asMacApp(page, {
    'Cabin Mac': { status: 'signing-in', needsYou: 0 },
    'Loft Mac': { status: 'confirming', needsYou: 0 },
  });
  const main = await openPhone(page);
  await expand(main, 'Other computers');
  const card = main.getByRole('region', { name: 'Other computers' });
  const dialog = page.getByRole('dialog', { name: 'Add a computer' });
  for (const [name, host] of [
    ['Cabin Mac', STUDIO],
    ['Loft Mac', 'loft.tail1234.ts.net'],
  ] as const) {
    await card.getByRole('button', { name: 'Add a computer' }).click();
    await dialog.getByLabel('Pairing link or address').fill(host);
    await dialog.getByLabel('Name').fill(name);
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  }
  for (const size of [WIDE, NARROW]) {
    await page.setViewportSize(size);
    await expect(
      card.getByText('Waiting for sign-in · finish Cloudflare’s emailed code in the window'),
    ).toBeVisible();
    await expect(card.getByText('Waiting for confirmation on Loft Mac')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.rs-list')
    .analyze();
  expect(axe.violations).toEqual([]);
});

test('a pairing request shows on any screen, and not twice on the Devices tab', async ({
  page,
}) => {
  const main = await openPhone(page);
  await turnOn(page);
  const code = await startPairing(page);
  await openDestination(page, 'Home');
  const prompt = page.getByRole('complementary', { name: 'Pairing request' });
  await expect(prompt).toHaveCount(0);

  const submitted = await asPhone(
    'POST',
    '/api/remote/pair',
    JSON.stringify({ code, deviceName: 'Laptop computer', kind: 'spark' }),
  );
  const { claim, matchCode } = JSON.parse(submitted.body) as { claim: string; matchCode: string };
  await expect(prompt.getByRole('status')).toHaveText(
    `Laptop computer wants to pair · ${matchCode}`,
    { timeout: 15_000 },
  );
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.pairing-prompt')
    .analyze();
  expect(axe.violations).toEqual([]);

  await prompt.getByRole('button', { name: 'Open Devices' }).click();
  await expect(page.getByRole('tab', { name: 'Devices', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(prompt).toHaveCount(0);
  await expect(main.locator('.ph-found').getByText('Laptop computer')).toBeVisible();

  await openDestination(page, 'Home');
  await prompt.getByRole('button', { name: 'Confirm' }).focus();
  await page.keyboard.press('Enter');
  await expect(prompt).toHaveCount(0);
  const claimed = await asPhone('POST', '/api/remote/pair/claim', JSON.stringify({ claim }));
  expect(JSON.parse(claimed.body)).toMatchObject({ status: 'paired' });
});

test('this computer and a saved Spark get a name and an icon of their own', async ({ page }) => {
  await asMacApp(page);
  const main = await openPhone(page);
  await expand(main, 'Other computers');
  const card = main.getByRole('region', { name: 'Other computers' });
  const own = card.getByRole('listitem').first();
  await expect(own.getByText('This computer', { exact: true })).toBeVisible();
  await expect(own.getByText(/sees this name when this one pairs/)).toBeVisible();
  await expect(own.getByRole('button', { name: /^Open/ })).toHaveCount(0);

  await card.getByRole('button', { name: 'Add a computer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a computer' });
  await dialog.getByLabel('Pairing link or address').fill(STUDIO);
  await dialog.getByLabel('Name').fill('Studio Mac');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  const profile = page.locator('.rail .nav-user');
  await profile.click();
  const sidebar = page.getByRole('dialog', { name: 'Profile' });
  await expect(sidebar.getByRole('button', { name: 'This computer', exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  const ownActions = own.getByRole('button', { name: 'Actions for This computer' });
  await ownActions.click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('New name for This computer').fill('Office');
  await page.keyboard.press('Enter');
  await expect(own.getByText('Office', { exact: true })).toBeVisible();
  await expect(ownActions).toBeFocused();
  const switcher = sidebar.getByRole('button', { name: 'Office', exact: true });
  await profile.click();
  await expect(switcher).toBeVisible();
  await page.keyboard.press('Escape');

  const studio = card.getByRole('listitem').filter({ hasText: 'Studio Mac' });
  await expect(studio.locator('img')).toHaveCount(0);
  await studio.locator('input[type="file"]').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(ONE_PIXEL_PNG, 'base64'),
  });
  const image = studio.locator('img');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBe(REMOTE_SPARK_ICON_SIZE);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.rs-list')
    .analyze();
  expect(axe.violations).toEqual([]);

  await profile.click();
  await switcher.click();
  const menu = page.getByRole('menu', { name: 'Computers' });
  await expect(menu.getByRole('menuitemradio', { name: 'Office' })).toBeChecked();
  await expect(menu.getByRole('menuitem', { name: /Studio Mac/ }).locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.keyboard.press('Escape');

  await studio.getByRole('button', { name: 'Actions for Studio Mac' }).click();
  await page.getByRole('menuitem', { name: 'Remove icon' }).click();
  await expect(studio.locator('img')).toHaveCount(0);
  await studio.getByRole('button', { name: 'Actions for Studio Mac' }).click();
  await expect(page.getByRole('menuitem', { name: 'Remove icon' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await ownActions.click();
  await page.getByRole('menuitem', { name: 'Use computer name' }).click();
  await profile.click();
  await expect(sidebar.getByRole('button', { name: 'This computer', exact: true })).toBeVisible();
});

test('outside the app the card only says where other Sparks open', async ({ page }) => {
  const main = await openPhone(page);
  await expand(main, 'Other computers');
  const card = main.getByRole('region', { name: 'Other computers' });
  await expect(card.getByText('Other computers open from the Spark Outpost app.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add a computer' })).toHaveCount(0);
});

test('a paired device never sees the Other computers card', async ({ page }) => {
  await asMacApp(page);
  await asPairedPhone(page);
  const main = await openPhone(page);
  await expect(main.getByRole('heading', { name: 'Remote control', level: 1 })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Other computers' })).toHaveCount(0);
  await expect(main.getByText('Other computers', { exact: true })).toHaveCount(0);
});

test('the host names a Spark that pairs and copies the pairing link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const main = await openPhone(page);
  await turnOn(page);
  const code = await startPairing(page);

  await main.getByRole('button', { name: 'Copy pairing link' }).click();
  await expect(main.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `${PHONE_ADDRESS}/#code=${code}`,
  );

  const submitted = await asPhone(
    'POST',
    '/api/remote/pair',
    JSON.stringify({ code, deviceName: 'Laptop Mac', kind: 'spark' }),
  );
  const { claim } = JSON.parse(submitted.body) as { claim: string };
  const found = main.locator('.ph-found');
  await expect(found.getByText('Laptop Mac')).toBeVisible();
  await expect(found.getByText('Spark Outpost')).toBeVisible();
  await found.getByRole('button', { name: 'Confirm' }).click();
  await asPhone('POST', '/api/remote/pair/claim', JSON.stringify({ claim }));

  const device = main.getByRole('listitem').filter({ hasText: 'Laptop Mac' });
  await expect(device.getByText('Spark Outpost')).toBeVisible();
});
