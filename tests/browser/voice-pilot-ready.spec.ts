import { expect, test } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { emitVoice, installFakeVoice } from './fake-voice.ts';

for (const scenario of ['read', 'end', 'expiry', 'other app', 'decline', 'revoked']) {
  test(`Keep Pilot ready · ${scenario}`, async ({ page }) => {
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
          await db.query('UPDATE runs SET route=$2 WHERE id=$1', [
            runId,
            { pilotSessionId: input.id, pilotReadyUntil: Date.now() + 90000 },
          ]);
          if (scenario === 'decline')
            await db.query("UPDATE approvals SET status='denied' WHERE run_id=$1", [runId]);
        }
        await route.fulfill({
          json: {
            conversationId,
            ...(scenario !== 'revoked' && { readyUntil: Date.now() + 90000 }),
            runId: requests.length === 1 ? runId : crypto.randomUUID(),
          },
        });
      });
      if (scenario === 'expiry') await page.clock.install();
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
      const ready = island.getByText('Ready for another question about Calculator');
      if (scenario === 'decline' || scenario === 'revoked') {
        await expect(island.getByText('Pilot report')).toBeVisible();
        await expect(ready).toHaveCount(0);
        await wake('What’s its window title?');
        await expect(island.getByRole('button', { name: 'Start Pilot' })).toBeVisible();
        expect(requests).toHaveLength(1);
        return;
      }
      await expect(ready).toBeVisible();
      const requireStart = async () => {
        await wake('Pilot mode, Read the display in Calculator');
        await expect(island.getByRole('button', { name: 'Start Pilot' })).toBeVisible();
        expect(requests).toHaveLength(1);
      };
      if (scenario === 'end') {
        let attempts = 0;
        await page.route('**/api/spark-assistant/pilot/*', async (route) => {
          if (++attempts <= 2) await route.abort();
          else await route.continue();
        });
        await island.getByRole('button', { name: 'End Pilot' }).click();
        await expect
          .poll(
            async () =>
              (
                await db.query("SELECT route->>'pilotReadyUntil' AS ready FROM runs WHERE id=$1", [
                  runId,
                ])
              ).rows[0].ready,
          )
          .toBeNull();
        await expect(ready).toHaveCount(0);
        await requireStart();
        return;
      }
      if (scenario === 'expiry') {
        await page.clock.fastForward(91000);
        await expect(ready).toHaveCount(0);
        await requireStart();
        return;
      }
      if (scenario === 'other app') {
        await wake('Pilot mode, read the selection in Notes');
        await expect(island.getByRole('button', { name: 'Start Pilot' })).toBeVisible();
        expect(requests).toHaveLength(1);
        return;
      }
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
}
