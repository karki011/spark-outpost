import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { pointAtScout } from './island-pointer.ts';
import {
  island,
  openNotchIsland,
  settled,
  type NotchSetup,
  type NotchWindow,
} from './island-notch-desktop.ts';

const SHOTS = process.env.ISLAND_SHOTS ?? '';
const MEETING_ID = '11111111-1111-4111-8111-111111111111';
const PLACES: Record<string, Partial<NotchSetup>> = {
  notch: {},
  flat: { notch: false },
};

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({
    path: path.join(SHOTS, `island-recording-${name}.png`),
    clip: { x: 240, y: 0, width: 800, height: 240 },
  });
}

async function recordMeeting(page: Page, title: string) {
  await page.route('**/api/meetings/status', (route) =>
    route.fulfill({
      json: { supported: true, available: true, reason: null, recordingId: MEETING_ID },
    }),
  );
  await page.route(`**/api/meetings/${MEETING_ID}`, (route) =>
    route.fulfill({
      json: {
        meeting: {
          id: MEETING_ID,
          title,
          source: 'adhoc',
          eventKey: null,
          calendarName: null,
          startedAt: new Date(Date.now() - 29_000).toISOString(),
          endedAt: null,
          state: 'recording',
          goal: '',
          userNotes: '',
          lineCount: 0,
          notesState: 'none',
          notesNote: null,
        },
        notes: null,
        attachments: [],
      },
    }),
  );
}

for (const [place, setup] of Object.entries(PLACES)) {
  test(`${place}: resting Scout shows a recording wave, clear of the notch and inside the resting window`, async ({
    page,
  }) => {
    await resetTestDatabase({ onboarded: true });
    await recordMeeting(page, 'Untitled meeting');
    await openNotchIsland(page, { size: 'large', autoExpand: false, ...setup });
    await expect(island(page)).toHaveAttribute('data-view', 'peek');
    const tag = island(page).locator('.isl-rec-tag');
    await expect(tag.locator('.isl-rec-wave i')).toHaveCount(18);
    await expect(island(page).locator('.isl-scout-btn')).toHaveAccessibleName(
      /recording a meeting/,
    );
    await settled(page);
    const box = (await tag.boundingBox())!;
    const top = setup.notch === false ? 0 : 32;
    expect(box.y).toBeGreaterThanOrEqual(top);
    const scout = (await island(page).locator('.isl-scout-wrap').boundingBox())!;
    expect(box.x).toBeGreaterThan(scout.x + scout.width * 0.9);
    if (setup.notch === false) {
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as NotchWindow).islandRest.at(-1)?.width ?? 0),
        )
        .toBeGreaterThanOrEqual(2 * (box.x + box.width - 640));
    }
    await shot(page, `rest-${place}`);
  });

  test(`${place}: the hover line keeps a long title, Assistant and Stop on one row`, async ({
    page,
  }) => {
    await resetTestDatabase({ onboarded: true });
    await recordMeeting(page, 'Quarterly pricing and packaging review with the whole team');
    await openNotchIsland(page, { size: 'large', autoExpand: false, ...setup });
    await expect(island(page).locator('.isl-rec-tag')).toBeVisible();
    await pointAtScout(page);
    const line = island(page).getByRole('region', { name: 'Recording' });
    await expect(line).toBeVisible();
    await expect(island(page).locator('.isl-rec-tag')).toHaveCount(0);
    await settled(page);
    const open = (await line.getByRole('button', { name: 'Assistant' }).boundingBox())!;
    const stop = (await line.getByRole('button', { name: 'Stop' }).boundingBox())!;
    const title = (await line.getByRole('button', { name: /^Quarterly/ }).boundingBox())!;
    const frame = (await line.boundingBox())!;
    expect(Math.abs(open.y - stop.y)).toBeLessThan(1);
    expect(stop.x).toBeGreaterThan(open.x + open.width);
    expect(title.x + title.width).toBeLessThanOrEqual(open.x);
    expect(stop.x + stop.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(frame.height).toBeLessThanOrEqual(56);
    await shot(page, `line-${place}`);
  });
}

test('Island opens the assistant from a recording and shares live questions and mode @packaged', async ({
  page,
}, info) => {
  test.skip(
    process.env.SPARK_PACKAGED !== '1' || process.env.SPARK_FAKE_MEETINGS !== '1',
    'needs packaged web and the meeting fixture',
  );
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  const started = await page.request.post('/api/meetings', { data: { title: 'Pricing review' } });
  expect(started.ok()).toBe(true);
  const {
    meeting: { id },
  } = (await started.json()) as { meeting: { id: string } };
  try {
    await openNotchIsland(page, { size: 'large', autoExpand: false });
    await expect(island(page).locator('.isl-rec-tag')).toBeVisible();
    await pointAtScout(page);
    await island(page)
      .getByRole('region', { name: 'Recording' })
      .getByRole('button', { name: 'Assistant' })
      .click();
    const panel = island(page).getByRole('region', { name: 'Meeting assistant' });
    await expect(panel.getByText('Pricing review')).toBeVisible();
    await panel.getByRole('button', { name: 'Transcript' }).click();
    await expect(panel).toContainText('apply it in January', { timeout: 15000 });
    await expect(panel.getByRole('button', { name: 'Open full transcript' })).toBeVisible();
    await settled(page);
    await page.screenshot({ path: info.outputPath('island-transcript.png') });
    const question = 'Which plan saw churn drop?';
    await panel.getByRole('textbox', { name: 'Ask about this meeting' }).fill(question);
    await panel.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(panel.getByText(question, { exact: true })).toBeVisible();
    await expect(panel.locator('.mt-assist-answer p').first()).not.toBeEmpty();
    await panel.getByRole('button', { name: 'On demand' }).click();
    await panel.getByRole('button', { name: 'Auto Q&A' }).click();
    await panel.getByRole('button', { name: 'Pause · 0.65 s' }).click();
    await panel.getByRole('button', { name: 'Relaxed · 1.2 s' }).click();
    await expect(panel.getByRole('button', { name: 'Pause · 1.2 s' })).toBeVisible();
    const state = (await (await page.request.get('/api/meeting-assistant')).json()) as {
      entries: { question: string; answer: string }[];
    };
    expect(state).toMatchObject({ id, mode: 'auto', pauseMs: 1200 });
    expect(state.entries.at(-1)?.question).toBe(question);
    await expect(panel.locator('.mt-assist-answer p').first()).toHaveText(
      state.entries.at(-1)!.answer,
    );
    await panel.getByRole('button', { name: 'Island opacity' }).click();
    const slider = panel.getByRole('slider', { name: 'Island opacity' });
    await slider.press('End');
    await expect(slider).toHaveValue('100');
    await slider.press('ArrowLeft');
    await expect(panel.getByText('99%')).toBeVisible();
    await slider.press('Escape');
    await expect(slider).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.screenshot({ path: info.outputPath('island-assistant.png') });
    await panel.getByRole('button', { name: 'Collapse assistant' }).click();
    await expect(panel).toHaveCount(0);
    const status = await (await page.request.get('/api/meetings/status')).json();
    expect(status).toMatchObject({ recordingId: id });
  } finally {
    await page.request.post(`/api/meetings/${id}/stop`);
  }
});
