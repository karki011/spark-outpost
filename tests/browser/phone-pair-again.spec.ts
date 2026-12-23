import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';
import {
  PHONE_ADDRESS,
  chooseDeviceAction,
  denyWaitingPhones,
  resetPhone,
  setFakeTailscale,
  expand,
} from './phone-support.ts';
import {
  arriveFromElsewhere,
  newPhone,
  openPhonePage,
  pairPhone,
  signedInAs,
  startPhoneNetwork,
  type PhoneNetwork,
} from './phone-tls-support.ts';

test.describe.configure({ timeout: 120_000 });

let network: PhoneNetwork;

test.beforeAll(async () => {
  network = await startPhoneNetwork();
});

test.afterAll(async () => {
  await network.close();
  setFakeTailscale(null);
});

test.beforeEach(async ({ page }) => {
  await resetPhone();
  await denyWaitingPhones(page);
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('a paired phone that arrives from another site or reopens the QR link lands in the app @packaged', async ({
  page,
}) => {
  const main = await openPhonePage(page);
  const phone = await newPhone(network);
  await pairPhone(main, phone, 'Kitchen phone');

  for (const address of [`${PHONE_ADDRESS}/`, `${PHONE_ADDRESS}/#code=AAAA-BBBB-CCCC`]) {
    const arrival = await arriveFromElsewhere(phone, address);
    await expect(arrival.page.getByRole('heading', { name: 'Pair this device' })).toHaveCount(0);
    expect(await signedInAs(arrival.page)).toBe('Kitchen phone');
    expect(arrival.documents).toEqual(['', '?spark_entry=1', '']);
    expect(arrival.cookieSent).toEqual([false, true, true]);
    await arrival.page.reload();
    expect(await signedInAs(arrival.page)).toBe('Kitchen phone');
    await arrival.page.close();
  }

  const typed = await phone.newPage();
  await typed.goto(`${PHONE_ADDRESS}/`);
  await expect(typed.getByRole('heading', { name: 'Pair this device' })).toHaveCount(0);
  expect(await signedInAs(typed)).toBe('Kitchen phone');

  const stranger = await newPhone(network);
  const unpaired = await arriveFromElsewhere(stranger, `${PHONE_ADDRESS}/chats`);
  await expect(unpaired.page.getByRole('heading', { name: 'Pair this device' })).toBeVisible();
  expect(unpaired.documents).toEqual(['', '?spark_entry=1']);
  expect(new URL(unpaired.page.url()).search).toBe('');
  expect(await signedInAs(unpaired.page)).toBeNull();

  const activity = main.getByRole('region', { name: 'Recent remote activity' });
  await expand(activity, 'Recent remote activity');
  await expect(activity.getByText('A device with no sign-in opened the pairing page')).toBeVisible({
    timeout: 15_000,
  });
  await phone.close();
  await stranger.close();
});

async function expectActivityLine(main: Locator, text: string) {
  const activity = main.getByRole('region', { name: 'Recent remote activity' });
  await expand(activity, 'Recent remote activity');
  const line = activity.getByText(text);
  const more = activity.getByRole('button', { name: 'Show more' });
  while (!(await line.isVisible()) && (await more.isVisible())) await more.click();
  await expect(line).toBeVisible();
}

test('pairing a phone again does not pile up devices', async ({ page }) => {
  const main = await openPhonePage(page);
  const devices = main.getByRole('region', { name: 'Devices', exact: true });
  const rows = devices.locator('.ph-devices').first().getByRole('listitem');
  const phone = await newPhone(network);
  await pairPhone(main, phone, 'Kitchen phone');
  await expect(rows).toHaveCount(1, { timeout: 15_000 });
  await expect(devices.getByRole('button', { name: /removed devices?$/ })).toHaveCount(0);

  await chooseDeviceAction(page, 'Kitchen phone', 'Revoke');
  await expect(devices.getByText('No device is paired yet.')).toBeVisible();
  await expect(devices.getByRole('button', { name: '1 removed device' })).toBeVisible();

  await pairPhone(main, phone, 'Kitchen phone');
  await expect(rows).toHaveCount(1, { timeout: 15_000 });
  await expect(rows.first()).toHaveClass(/fresh/);
  const removed = devices.getByRole('button', { name: '1 removed device' });
  await expect(removed).toHaveAttribute('aria-expanded', 'false');
  await removed.focus();
  await page.keyboard.press('Enter');
  await expect(removed).toHaveAttribute('aria-expanded', 'true');
  await expect(
    devices.getByRole('list', { name: 'Removed devices' }).getByRole('listitem'),
  ).toHaveText(/Kitchen phone.*Replaced when it paired again.*Cannot connect/);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('.ph')
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.keyboard.press('Enter');

  await phone.close();
  const second = await newPhone(network);
  await pairPhone(main, second, 'kitchen phone');
  await expect(rows).toHaveCount(2, { timeout: 15_000 });
  await expect(rows.nth(0)).toContainText('Not seen since');
  await expect(rows.nth(1)).toContainText('Last seen');
  await expect(rows.nth(1)).toHaveClass(/fresh/);
  await expect(
    devices.getByRole('button', { name: 'Actions for kitchen phone', exact: true }),
  ).toBeVisible();
  await chooseDeviceAction(page, 'Kitchen phone', 'Remove old entry');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('kitchen phone');
  await expect(devices.getByRole('button', { name: '2 removed devices' })).toBeVisible();
  await expectActivityLine(main, 'Kitchen phone asked to pair again (it was removed on this Mac)');
  await second.close();
});

test('a paired phone controls only a live meeting after permission is granted @packaged', async ({
  page,
}, info) => {
  test.skip(
    process.env.SPARK_PACKAGED !== '1' || process.env.SPARK_FAKE_MEETINGS !== '1',
    'needs packaged web and the meeting fixture',
  );
  const main = await openPhonePage(page);
  const context = await newPhone(network);
  const phone = await pairPhone(main, context, 'Meeting phone');
  const more = phone
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'More' });
  await more.click();
  const entry = phone.getByRole('button', { name: 'Meeting assistant', exact: true });
  await expect(entry).toHaveCount(0);
  await phone.keyboard.press('Escape');
  const region = main.getByRole('region', { name: 'What paired devices can do' });
  await expand(region, 'High risk');
  const toggle = region.getByRole('switch', { name: 'Use the live meeting assistant' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const started = await page.request.post('/api/meetings', {
    data: { title: 'Team pricing review' },
  });
  expect(started.ok()).toBe(true);
  const {
    meeting: { id },
  } = (await started.json()) as { meeting: { id: string } };
  try {
    await more.click();
    await entry.click();
    const panel = phone.getByRole('dialog', { name: 'Meeting assistant' });
    await expect(panel.getByText('Team pricing review')).toBeVisible();
    await panel.getByRole('button', { name: 'Transcript' }).click();
    await expect(panel).toContainText('apply it in January', { timeout: 15000 });
    await panel.locator('.mt-assist-scroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await phone.screenshot({ path: info.outputPath('phone-transcript.png') });
    const path = '/api/meeting-assistant';
    const desktopQuestion = 'Which customers should keep their current price?';
    const phoneQuestion = 'What happens at renewal?';
    const asked = await page.request.post(path, {
      data: {
        id,
        action: { kind: 'ask', requestId: crypto.randomUUID(), question: desktopQuestion },
      },
    });
    expect(asked.ok()).toBe(true);
    await panel.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(panel.getByText(desktopQuestion, { exact: true })).toBeVisible();
    await panel.getByRole('textbox', { name: 'Ask about this meeting' }).fill(phoneQuestion);
    await panel.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(panel.getByText(phoneQuestion, { exact: true })).toBeVisible();
    const state = (await (await page.request.get(path)).json()) as {
      entries: { question: string; answer: string }[];
    };
    expect(state.entries.map((entry) => entry.question)).toEqual([desktopQuestion, phoneQuestion]);
    for (const entry of state.entries) {
      expect(entry.answer).not.toBe('');
      await expect(panel.getByText(entry.answer, { exact: true })).toBeAttached();
    }
    await phone.screenshot({ path: info.outputPath('phone-questions.png') });
    await panel.getByRole('button', { name: 'Screen', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Requested' })).toBeDisabled();
    expect(
      ((await (await page.request.get(path)).json()) as { screenRequested: boolean })
        .screenRequested,
    ).toBe(true);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(panel.getByText(phoneQuestion, { exact: true })).toHaveCount(0);
    await expect(panel.getByText('Team pricing review')).toHaveCount(0);
    await phone.keyboard.press('Escape');
    await more.click();
    await expect(entry).toHaveCount(0);
    await phone.keyboard.press('Escape');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await more.click();
    await entry.click();
    await expect(panel.getByText(phoneQuestion, { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'On demand' }).click();
    await panel.getByRole('button', { name: 'Listen only' }).click();
    await expect(panel.getByRole('button', { name: 'Listen only' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect
      .poll(
        async () =>
          ((await (await page.request.get('/api/meeting-assistant')).json()) as { mode: string })
            .mode,
      )
      .toBe('listen');
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await panel.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect(panel).toContainText('No recording in progress.');
    await expect(panel).not.toContainText('Team pricing review');
    await phone.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  } finally {
    await page.request.post(`/api/meetings/${id}/stop`, { data: {} });
    await context.close();
  }
});
