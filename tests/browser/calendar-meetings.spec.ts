import { rmSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { apiNow, matchApiClock } from './api-clock.ts';
import { resetTestDatabase } from './database.ts';
import { openDestination, openSettingsTab } from './command-menu.ts';
import { FAKE_CALENDAR_STATE } from './stub-config.ts';

test.skip(
  process.env.SPARK_FAKE_CALENDAR !== '1' || process.env.SPARK_FAKE_MEETINGS !== '1',
  'needs SPARK_FAKE_CALENDAR=1 and SPARK_FAKE_MEETINGS=1',
);
test.describe.configure({ mode: 'serial' });

const MINUTE = 60_000;
const today = (page: Page) => page.getByRole('main', { name: 'Today' });

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  const anchor = Math.floor(apiNow() / MINUTE) * MINUTE;
  writeFileSync(FAKE_CALENDAR_STATE, JSON.stringify({ anchor, day: true }));
  await matchApiClock(page);
  const response = await page.request.post('/api/calendar/connect', { data: {} });
  expect(response.ok()).toBe(true);
});

test.afterAll(() => {
  rmSync(FAKE_CALENDAR_STATE, { force: true });
});

async function openMeetings(page: Page) {
  await page.goto('/');
  await openDestination(page, 'Today');
  await today(page).getByRole('tab', { name: 'Transcripts' }).click();
}

async function notesState(page: Page, id: string): Promise<string> {
  const response = await page.request.get(`/api/meetings/${id}`);
  const detail = (await response.json()) as { meeting: { notesState: string } };
  return detail.meeting.notesState;
}

test('a meeting is recorded, transcribed, written up, found by search and kept across a reload', async ({
  page,
}) => {
  await openMeetings(page);
  const main = today(page);
  await main.getByRole('button', { name: 'New meeting' }).click();

  await expect(main.getByText('Recording').first()).toBeVisible();
  const railRecording = page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: /^Recording .* Open transcript$/ });
  await expect(railRecording).toContainText('Rec');
  const list = main.getByRole('list', { name: 'Meetings' });
  await list.getByRole('button').first().click();
  await main
    .getByRole('tablist', { name: 'Meeting sections' })
    .getByRole('tab', { name: /^Transcript/ })
    .click();
  const transcript = main.getByRole('list', { name: 'Transcript' });
  await expect(transcript).toContainText('churn');
  await expect(transcript).toContainText('Others');
  await expect(transcript).toContainText('You');
  await expect(transcript).toContainText('apply it in January', { timeout: 15_000 });

  const size = page.viewportSize()!;
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await page.setViewportSize({ width: 920, height: 560 });
  await expect
    .poll(() =>
      main.locator('.mt-transcript').evaluate((el) => el.scrollHeight > el.clientHeight + 20),
    )
    .toBe(true);
  expect(
    await main.locator('.home').evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
  await expect(async () => {
    const side = await main.getByRole('region', { name: 'Meeting history' }).boundingBox();
    const open = await main.getByRole('region', { name: 'Open meeting' }).boundingBox();
    expect(open!.x).toBeGreaterThanOrEqual(side!.x + side!.width - 1);
    expect(open!.width).toBeGreaterThan(side!.width);
  }).toPass({ timeout: 5000 });
  await page.setViewportSize(size);
  await page.keyboard.press(process.platform === 'darwin' ? 'Control+Meta+s' : 'Control+Alt+s');
  await expect(page.getByRole('navigation', { name: 'Camps' })).toBeVisible();

  const status = await (await page.request.get('/api/meetings/status')).json();
  const id = (status as { recordingId: string }).recordingId;
  await main.getByRole('button', { name: 'Stop' }).first().click();
  await expect(main.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(railRecording).toHaveCount(0);
  await expect.poll(() => notesState(page, id), { timeout: 30_000 }).toBe('ready');
  await main.getByRole('tab', { name: 'Notes' }).click();
  await expect(main.getByRole('button', { name: 'Write again' })).toBeVisible();

  await main.getByRole('searchbox', { name: 'Search meetings' }).fill('churn');
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(list).toContainText('churn');
  await main.getByRole('searchbox', { name: 'Search meetings' }).fill('zebra');
  await expect(list.getByRole('button')).toHaveCount(0);

  await main.getByRole('tab', { name: 'Calendar' }).click();
  await expect(main.getByRole('radio', { name: 'Month' })).toBeVisible();
  await expect(main.getByRole('searchbox', { name: 'Search meetings' })).toHaveCount(0);
  await main.getByRole('tab', { name: 'Transcripts' }).click();
  await expect(main.getByRole('searchbox', { name: 'Search meetings' })).toHaveValue('zebra');
  await expect(main.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');

  await page.reload();
  await expect(today(page).getByRole('tab', { name: 'Transcripts' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(today(page).getByRole('radio', { name: 'Month' })).toHaveCount(0);
  await expect(today(page).getByRole('list', { name: 'Meetings' }).getByRole('button')).toHaveCount(
    1,
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test('with no calendar connected, Today offers Connect calendar and Transcripts records a new meeting', async ({
  page,
}) => {
  const response = await page.request.post('/api/calendar/disconnect', { data: {} });
  expect(response.ok()).toBe(true);
  await page.goto('/');
  await openDestination(page, 'Today');
  const main = today(page);
  await expect(main.getByRole('tab', { name: 'Calendar' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(main.getByRole('button', { name: 'Connect calendar' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Refresh now' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'New meeting' })).toBeHidden();

  await main.getByRole('tab', { name: 'Transcripts' }).click();
  await main.getByRole('button', { name: 'New meeting' }).click();
  await expect(main.getByText('Recording').first()).toBeVisible();

  await openDestination(page, 'Home');
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: /^Recording .* Open transcript$/ })
    .click();
  await expect(main.getByRole('tab', { name: 'Transcripts' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(main.getByRole('region', { name: 'Open meeting' })).toBeVisible();
  const status = await page.request.get('/api/meetings/status');
  const { recordingId } = (await status.json()) as { recordingId: string };
  await page.request.post(`/api/meetings/${recordingId}/stop`);
});

test('a calendar meeting offers Take notes and shows it is recording', async ({ page }) => {
  await page.goto('/');
  await openDestination(page, 'Today');
  const main = today(page);
  await main.getByRole('radio', { name: 'Day' }).click();
  await main
    .getByRole('button', { name: /^Design review/ })
    .first()
    .click();
  await main.getByRole('button', { name: 'Take notes' }).click();
  await expect(main.getByText('Recording').first()).toBeVisible();
  const status = (await (await page.request.get('/api/meetings/status')).json()) as {
    recordingId: string;
  };
  const detail = (await (await page.request.get(`/api/meetings/${status.recordingId}`)).json()) as {
    meeting: { title: string; source: string };
  };
  expect(detail.meeting).toMatchObject({ title: 'Design review', source: 'calendar' });
  await main.getByRole('button', { name: 'Stop' }).first().click();
  await expect(main.getByRole('button', { name: 'Stop' })).toHaveCount(0);
});

async function pickMeeting(page: Page, picker: string, choice: RegExp) {
  await page.getByRole('button', { name: picker, exact: true }).click();
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/meetings/model') && response.ok(),
  );
  await page
    .getByRole('menu', { name: picker })
    .getByRole('menuitemradio', { name: choice })
    .click();
  await saved;
}

test('the meeting provider and effort are kept, and a new meeting’s questions start on them', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude', 'codex'], catalog: true });
  expect((await page.request.post('/api/calendar/connect', { data: {} })).ok()).toBe(true);
  await page.goto('/');
  await openSettingsTab(page, 'Notifications');
  const provider = page.getByRole('button', { name: 'Meeting provider', exact: true });
  await expect(provider).toHaveText('Same as default chat provider');
  await expect(page.getByRole('button', { name: 'Meeting model', exact: true })).toHaveText(
    'Fast (recommended)',
  );

  await pickMeeting(page, 'Meeting provider', /^Codex/);
  await pickMeeting(page, 'Meeting effort', /^high/);
  await page.reload();
  await openSettingsTab(page, 'Notifications');
  await expect(page.getByRole('button', { name: 'Meeting provider', exact: true })).toHaveText(
    'Codex',
  );
  await expect(page.getByRole('button', { name: 'Meeting effort', exact: true })).toHaveText(
    'high',
  );
  const saved = await (await page.request.get('/api/meetings/model')).json();
  expect(saved.settings).toEqual({ provider: 'codex', model: null, effort: 'high' });
  expect(saved.runsOn).toMatchObject({ provider: 'codex', effort: 'high' });

  const started = await (
    await page.request.post('/api/meetings', { data: { title: 'Sync' } })
  ).json();
  const id = (started as { meeting: { id: string } }).meeting.id;
  await page.request.post(`/api/meetings/${id}/stop`, { data: {} });
  await openMeetings(page);
  await today(page).getByRole('list', { name: 'Meetings' }).getByRole('button').first().click();
  await expect(today(page).getByText('Ask about this meeting')).toBeVisible();
  const chatId = await page.evaluate(
    (meetingId) => localStorage.getItem(`spark-outpost.meetings.chat.${meetingId}`),
    id,
  );
  await expect
    .poll(async () => {
      const chat = await page.request.get(`/api/conversations/${chatId}`);
      if (!chat.ok()) return null;
      const { settings } = (await chat.json()) as {
        settings: { provider: string; effort: string };
      };
      return [settings.provider, settings.effort];
    })
    .toEqual(['codex', 'high']);
});

test('a finished meeting is shared as a link and the link is stopped', async ({ page }) => {
  const started = await (
    await page.request.post('/api/meetings', { data: { title: 'Launch review' } })
  ).json();
  const id = (started as { meeting: { id: string } }).meeting.id;
  await openMeetings(page);
  await today(page).getByRole('list', { name: 'Meetings' }).getByRole('button').first().click();
  const share = today(page).getByRole('button', { name: 'Share…' });
  await expect(share).toHaveAttribute('aria-disabled', 'true');

  await page.request.post(`/api/meetings/${id}/stop`, { data: {} });
  await expect.poll(() => notesState(page, id), { timeout: 30_000 }).toBe('ready');
  await expect(share).toHaveAttribute('aria-disabled', 'false');
  await share.click();
  const confirm = page.getByRole('dialog', { name: 'Share “Launch review”?' });
  await expect(confirm).toContainText('The transcript stays on this Mac');
  await confirm.getByRole('button', { name: 'Create link' }).click();

  const shared = page.getByRole('dialog', { name: 'Shared' });
  await expect(shared.getByRole('textbox', { name: 'Link' })).toHaveValue(
    /\/a\/[A-Za-z0-9_-]{22}$/,
  );
  await shared.getByRole('button', { name: 'Done' }).click();
  const sharedButton = today(page).getByRole('button', { name: 'Shared' });
  await expect(sharedButton).toBeFocused();

  await sharedButton.click();
  await page
    .getByRole('dialog', { name: 'Shared' })
    .getByRole('button', { name: 'Stop sharing' })
    .click();
  await expect(today(page).getByRole('button', { name: 'Share…' })).toBeVisible();
  const status = await (await page.request.get(`/api/meetings/${id}/share`)).json();
  expect((status as { share: unknown }).share).toBeNull();
});
