import { expect, test } from '@playwright/test';
import { openSettingsTab } from './command-menu.ts';
import { openTestDb, resetTestDatabase } from './database.ts';
import { emitVoice, installFakeVoice, voiceCalls } from './fake-voice.ts';

test('Pilot requires a click, collapses on start and stops only the requested run', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  const db = openTestDb();
  try {
    await db.query('UPDATE profiles SET mac_control = true');
  } finally {
    await db.end();
  }
  await installFakeVoice(page, { speakAnswers: true, accessibility: true });
  const runId = crypto.randomUUID();
  const conversationId = crypto.randomUUID();
  const requests: unknown[] = [];
  const cancels: string[] = [];
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/spark-assistant/pilot', async (route) => {
    requests.push(route.request().postDataJSON());
    await started;
    await route.fulfill({ json: { conversationId, runId } });
  });
  await page.route('**/api/runs/*/cancel', async (route) => {
    cancels.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 409, json: { error: 'Run already finished' } });
  });
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await emitVoice(page, { kind: 'wakeStop' });
  await emitVoice(page, { kind: 'wake', text: 'Pilot mode, open Calculator.', handsFree: true });
  await island.getByRole('button', { name: 'Show Pilot request' }).click();
  await expect(island.getByText('open Calculator.', { exact: true })).toBeVisible();
  await emitVoice(page, { kind: 'wake', text: 'yes', handsFree: true });
  const start = island.getByRole('button', { name: 'Start Pilot' });
  await expect(start).toBeVisible();
  expect(requests).toEqual([]);
  await emitVoice(page, { kind: 'wake', text: 'What’s its window title?', handsFree: true });
  await expect(
    island.getByText('Read the window title in Calculator', { exact: true }),
  ).toBeVisible();
  expect(requests).toEqual([]);
  await start.click();
  await expect
    .poll(() => requests)
    .toEqual([{ id: expect.any(String), content: 'Read the window title in Calculator' }]);
  await expect(island).toHaveAttribute('data-view', 'peek');
  await island.getByRole('button', { name: 'Show Pilot progress' }).click();
  await expect(island.getByRole('button', { name: 'Stop Pilot' })).toBeVisible();
  await emitVoice(page, { kind: 'wake', text: 'Actually, check Clock.', handsFree: true });
  await expect(island.getByText('Next request · check Clock.')).toBeVisible();
  await emitVoice(page, { kind: 'wakeStop' });
  await expect(island.getByText('Next request · check Clock.')).toHaveCount(0);
  await expect(island.getByText('Stopping Pilot…')).toBeVisible();
  expect(cancels).toEqual([]);
  release();
  await expect.poll(() => cancels).toEqual([`/api/runs/${runId}/cancel`]);
  expect((await voiceCalls(page)).some((call) => call.op === 'speak')).toBe(false);
});

test('Scout recovers a waiting Pilot and opens the exact chat without accepting a spoken yes', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { speakAnswers: true });
  const response = await page.request.post('/api/spark-assistant', { data: {} });
  const { conversationId } = await response.json();
  const runId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const approvalId = crypto.randomUUID();
  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO messages (id,conversation_id,role,content) VALUES ($1,$2,'user','Open Calculator')`,
      [messageId, conversationId],
    );
    await db.query(
      `INSERT INTO runs (id,conversation_id,user_message_id,provider,status,source,voice_pilot,started_at) VALUES ($1,$2,$3,'fake','awaiting_approval','voice',true,now())`,
      [runId, conversationId, messageId],
    );
    await db.query(
      `INSERT INTO approvals (id,run_id,tool_call_id,kind,title,payload,payload_hash,options,status)
      VALUES ($1,$2,$3,'spark_action','Use Calculator?',$4,'hash',$5,'pending')`,
      [
        approvalId,
        runId,
        crypto.randomUUID(),
        {
          command: null,
          cwd: null,
          paths: [],
          diffs: [],
          truncated: false,
          sparkAction: {
            action: 'mac_use_app',
            pilot: true,
            app: 'Calculator',
            bundleId: 'com.apple.calculator',
            first: 'Open',
          },
          sparkResult: { state: 'waiting', message: null, url: null },
        },
        JSON.stringify([
          { optionId: 'confirm', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'decline', name: 'Deny', kind: 'reject_once' },
        ]),
      ],
    );
  } finally {
    await db.end();
  }
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /approvals|queue|pilot|cancel/.test(r.url())) writes.push(r.url());
  });
  await page.goto('/island');
  const scout = page.getByRole('button', { name: 'Pilot needs you. Review in Spark' });
  await expect(scout).toBeVisible();
  await expect(page.locator('.isl-pbadge')).toHaveText('!');
  await emitVoice(page, { kind: 'wake', text: 'yes', handsFree: true });
  await page.evaluate(() => {
    const desktop = (
      window as unknown as { sparkDesktop: { island: { openChat: (...ids: string[]) => void } } }
    ).sparkDesktop;
    desktop.island.openChat = (...ids) => {
      (window as unknown as { openedChats: string[] }).openedChats = ids;
    };
  });
  await scout.click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { openedChats: string[] }).openedChats))
    .toEqual([conversationId, runId, approvalId]);
  expect(writes).toEqual([]);
});

test('a correction stops the pending Pilot and only starts the latest task after a new click', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page, { accessibility: true });
  const response = await page.request.post('/api/spark-assistant', { data: {} });
  const { conversationId } = await response.json();
  const runId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const db = openTestDb();
  try {
    await db.query('UPDATE profiles SET mac_control = true');
    await db.query(
      "INSERT INTO messages (id,conversation_id,role,content) VALUES ($1,$2,'user','Read Notes')",
      [messageId, conversationId],
    );
    await db.query(
      "INSERT INTO runs (id,conversation_id,user_message_id,provider,status,source,voice_pilot,started_at) VALUES ($1,$2,$3,'fake','queued','voice',true,now())",
      [runId, conversationId, messageId],
    );
    await page.route('**/api/runs/*/cancel', async (route) => {
      expect(route.request().url()).toContain(runId);
      await db.query("UPDATE runs SET status='cancelled', finished_at=now() WHERE id=$1", [runId]);
      await route.continue();
    });
    const requests: string[] = [];
    await page.route('**/api/spark-assistant/pilot', async (route) => {
      requests.push(route.request().postDataJSON().content);
      await route.fulfill({ json: { conversationId, runId: crypto.randomUUID() } });
    });
    await page.goto('/island');
    const wake = (text: string) => emitVoice(page, { kind: 'wake', text, handsFree: true });
    await page.getByRole('button', { name: 'Show Pilot progress' }).click();
    await expect(
      page.getByRole('region', { name: 'Pilot' }).getByText('Read Notes', { exact: true }),
    ).toBeVisible();
    const cancelled = page.waitForResponse((r) => r.url().endsWith('/runs/' + runId + '/cancel'));
    await wake('Actually, inspect Clock.');
    expect((await cancelled).ok()).toBe(true);
    await wake('Instead, read the Calculator display.');
    await wake('yes');
    expect(requests).toEqual([]);
    const show = page.getByRole('button', { name: 'Show Pilot request' });
    if (await show.isVisible()) await show.click();
    await expect(page.getByText('read the Calculator display.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start Pilot' }).click();
    await expect.poll(() => requests).toEqual(['read the Calculator display.']);
  } finally {
    await db.end();
  }
});

test('Jev routing requires a connection and explicit opt-in in Voice settings', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page);
  await page.goto('/');
  await openSettingsTab(page, 'Voice');
  const toggle = page.getByRole('switch', { name: 'Route Pilot requests with Jev' });
  await expect(page.getByRole('switch', { name: 'Speak answers' })).toBeVisible();
  await expect(toggle).toHaveCount(0);
  await page.goto('about:blank');
  await resetTestDatabase({ onboarded: true, jev: true });
  await page.goto('/');
  await openSettingsTab(page, 'Voice');
  await expect(toggle).not.toBeChecked();
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
});

for (const { jev, jevRouting } of [
  { jev: true, jevRouting: true },
  { jev: true, jevRouting: false },
  { jev: false, jevRouting: true },
]) {
  test(`Pilot disclosure and routing match connection ${jev} and preference ${jevRouting}`, async ({
    page,
  }) => {
    await resetTestDatabase({ onboarded: true, jev });
    const db = openTestDb();
    try {
      await db.query('UPDATE profiles SET mac_control = true');
    } finally {
      await db.end();
    }
    await installFakeVoice(page, { jevRouting });
    const requests: unknown[] = [];
    await page.route('**/api/spark-assistant/pilot', async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({
        json: { conversationId: crypto.randomUUID(), runId: crypto.randomUUID() },
      });
    });
    await page.goto('/island');
    const island = page.getByRole('region', { name: 'Spark Island' });
    await expect(island).toBeVisible();
    await emitVoice(page, { kind: 'wake', text: 'Pilot mode, open Calculator.', handsFree: true });
    await island.getByRole('button', { name: 'Show Pilot request' }).click();
    const start = island.getByRole('button', { name: 'Start Pilot' });
    await expect(start).toBeVisible();
    await expect(island.getByText(/TypeSafe’s Jev/)).toHaveCount(jev && jevRouting ? 1 : 0);
    expect(requests).toEqual([]);
    await start.click();
    await expect
      .poll(() => requests)
      .toEqual([
        {
          id: expect.any(String),
          content: 'open Calculator.',
          ...(jev && jevRouting ? { jevRouting: true } : {}),
        },
      ]);
  });
}

for (const browser of ['Chrome', 'Safari']) {
  test(`Pilot confirms the exact YouTube search in ${browser} on this Mac only`, async ({
    page,
  }) => {
    await resetTestDatabase({ onboarded: true });
    const db = openTestDb();
    try {
      await db.query('UPDATE profiles SET mac_control = true');
    } finally {
      await db.end();
    }
    const searchFailure = browser === 'Safari';
    await installFakeVoice(page, { searchFailure, jevRouting: true });
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /spark-assistant|messages|queue/.test(r.url()))
        writes.push(r.url());
    });
    await page.goto('/island');
    const island = page.getByRole('region', { name: 'Spark Island' });
    await expect(island).toBeVisible();
    const content = `open ${browser}, go to YouTube, and search for best Nepali songs.`;
    const wake = () =>
      emitVoice(page, {
        kind: 'wake',
        text: browser === 'Chrome' ? content : `Pilot mode, ${content}`,
        handsFree: true,
      });
    const calls = async () => (await voiceCalls(page)).filter((c) => c.op === 'pilotSearch');
    await wake();
    await island.getByRole('button', { name: 'Show Pilot request' }).click();
    await expect(island.getByText(`Search YouTube in ${browser}?`)).toBeVisible();
    await expect(island.getByText('best Nepali songs', { exact: true })).toBeVisible();
    await emitVoice(page, { kind: 'wake', text: 'yes', handsFree: true });
    const button = island.getByRole('button', { name: 'Search YouTube' });
    await expect(button).toBeVisible();
    await expect(island.getByRole('button', { name: 'Start Pilot' })).toHaveCount(0);
    expect(await calls()).toEqual([]);
    await button.click();
    await expect(
      island.getByText(
        searchFailure ? 'Check Safari before trying again.' : 'Opened a YouTube search.',
      ),
    ).toBeVisible();
    await expect(button).toHaveCount(0);
    expect(await calls()).toEqual([{ op: 'pilotSearch', args: [content] }]);
    expect(writes).toEqual([]);
  });
}

test('Dismissing a local YouTube request clears the pending browser action', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await installFakeVoice(page);
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  await emitVoice(page, {
    kind: 'wake',
    text: 'Open Chrome, search YouTube for best Nepali songs.',
    handsFree: true,
  });
  await island.getByRole('button', { name: 'Show Pilot request' }).click();
  await island.getByRole('button', { name: 'Dismiss' }).click();
  await expect(island.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  expect(
    (await voiceCalls(page)).filter((c) => c.op === 'pilotSearch' || c.op === 'dismissSearch'),
  ).toEqual([{ op: 'dismissSearch', args: [] }]);
});

test('a spoken result number needs a new local playback approval', async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  const db = openTestDb();
  try {
    await db.query('UPDATE profiles SET mac_control = true');
  } finally {
    await db.end();
  }
  await installFakeVoice(page);
  await page.goto('/island');
  const island = page.getByRole('region', { name: 'Spark Island' });
  await expect(island).toBeVisible();
  const wake = (text: string) => emitVoice(page, { kind: 'wake', text, handsFree: true });
  await wake('open Chrome and search YouTube for ocean waves');
  await island.getByRole('button', { name: 'Show Pilot request' }).click();
  await island.getByRole('button', { name: 'Search YouTube' }).click();
  await expect(island.getByText('Opened a YouTube search.')).toBeVisible();
  await wake('play the second one');
  await expect(island.getByText('Play video 2 in Chrome?')).toBeVisible();
  await expect(island.getByText('ocean waves', { exact: true })).toBeVisible();
  const calls = async () => (await voiceCalls(page)).filter((c) => c.op === 'pilotSearch');
  expect(await calls()).toHaveLength(1);
  await island.getByRole('button', { name: 'Play video' }).click();
  await expect.poll(calls).toHaveLength(2);
});

test('Keep Pilot ready skips only the next Start click for a same-app question', async ({
  page,
}) => {
  await resetTestDatabase({ onboarded: true });
  const response = await page.request.post('/api/spark-assistant', { data: {} });
  const { conversationId } = await response.json();
  const db = openTestDb();
  try {
    await db.query('UPDATE profiles SET mac_control=true');
    await installFakeVoice(page, { wakeWord: true, accessibility: true });
    const runId = crypto.randomUUID();
    const requests: unknown[] = [];
    await page.route('**/api/spark-assistant/pilot', async (route) => {
      const input = route.request().postDataJSON();
      requests.push(input);
      if (requests.length === 1) {
        await db.query(
          "INSERT INTO messages (id,conversation_id,role,content) VALUES ($1,$2,'user',$3)",
          [input.id, conversationId, input.content],
        );
        await db.query(
          "INSERT INTO runs (id,conversation_id,user_message_id,provider,status,source,voice_pilot,started_at,finished_at) VALUES ($1,$2,$3,'fake','succeeded','voice',true,now(),now())",
          [runId, conversationId, input.id],
        );
        await db.query(
          `INSERT INTO approvals (id,run_id,tool_call_id,kind,title,payload,payload_hash,options,status,decided_by,decided_at)
 VALUES ($1,$2,$3,'spark_action','Use Calculator?',$4,'hash',$5,'allowed','user',now())`,
          [
            crypto.randomUUID(),
            runId,
            crypto.randomUUID(),
            {
              command: null,
              cwd: null,
              paths: [],
              diffs: [],
              truncated: false,
              sparkAction: {
                action: 'mac_use_app',
                pilot: true,
                app: 'Calculator',
                bundleId: 'com.apple.calculator',
                first: 'Open',
              },
              sparkResult: { state: 'waiting', message: null, url: null },
            },
            JSON.stringify([
              { optionId: 'confirm', name: 'Allow once', kind: 'allow_once' },
              { optionId: 'decline', name: 'Deny', kind: 'reject_once' },
            ]),
          ],
        );
      }
      await route.fulfill({
        json: { conversationId, runId: requests.length === 1 ? runId : crypto.randomUUID() },
      });
    });
    await page.goto('/island');
    const island = page.getByRole('region', { name: 'Spark Island' });
    await expect(island).toBeVisible();
    const wake = (text: string) => emitVoice(page, { kind: 'wake', text, handsFree: true });
    await wake('Pilot mode, open Calculator.');
    await island.getByRole('button', { name: 'Show Pilot request' }).click();
    const keep = island.getByRole('checkbox', { name: /Keep Pilot ready/ });
    await expect(keep).not.toBeChecked();
    await keep.check();
    await island.getByRole('button', { name: 'Start Pilot' }).click();
    await island.getByRole('button', { name: /Show Pilot (progress|follow-ups)/ }).click();
    await expect(island.getByText('Ready for another question about Calculator')).toBeVisible();
    expect(requests).toEqual([
      { id: expect.any(String), content: 'open Calculator.', followUp: 'ready' },
    ]);
    await wake('What’s its window title?');
    await expect
      .poll(() => requests[1])
      .toEqual({
        id: expect.any(String),
        content: 'Read the window title in Calculator',
        followUp: runId,
      });
  } finally {
    await db.end();
  }
});
