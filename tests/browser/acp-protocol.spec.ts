import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { resetTestDatabase, openTestDb } from './database.ts';
import { openChats } from './navigation.ts';
import { openSettingsTab } from './command-menu.ts';
import { chatRepo, linkedChat, send } from './project-chat-kit.ts';

for (const provider of ['claude', 'codex'] as const) {
  test(`live ${provider} reads a marker through ACP`, async ({ page }, info) => {
    test.skip(!info.config.metadata.liveAcp, 'Run with playwright.acp-live.config.ts');
    await resetTestDatabase({ onboarded: true, connected: [provider] });
    const repo = chatRepo();
    const marker = randomUUID();
    const db = openTestDb();
    try {
      await page.goto('/');
      await openSettingsTab(page, 'Chats & autonomy');
      await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
      const toggle = page.getByRole('switch', { name: 'ACP v2 preview', exact: true });
      const initial = process.env.SPARK_ACP_V2 === '1';
      await expect(toggle).toBeChecked({ checked: initial });
      await toggle.click();
      await expect
        .poll(async () => (await (await page.request.get('/api/setup')).json()).profile.acpV2)
        .toBe(!initial);
      await page.keyboard.press('Escape');
      repo.commit('marker.txt', marker);
      await linkedChat(page, repo);
      const input = page.getByRole('textbox', { name: 'Message' });
      await input.fill(
        'Use a tool to read marker.txt in the linked folder. Reply with only its contents.',
      );
      await input.press('Enter');
      await expect(page.locator('.msg.ai .md', { hasText: marker }).first()).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.locator('.mood', { hasText: 'done' })).toBeVisible({ timeout: 20_000 });
      const { rows } = await db.query(
        `SELECT DISTINCT r.provider, l.payload #>> '{result,protocolVersion}' AS version
           FROM run_protocol_log l JOIN runs r ON r.id = l.run_id
          WHERE l.method = 'initialize' AND l.direction = 'from_agent' AND r.status = 'succeeded'`,
      );
      expect(rows).toEqual([{ provider, version: initial ? '1' : '2' }]);
    } finally {
      await db.end();
      repo.remove();
    }
  });
}

for (const provider of ['claude', 'codex'] as const) {
  test(`live ${provider} ACP v2 extended session`, async ({ page }, info) => {
    test.skip(
      !info.config.metadata.liveAcp || process.env.SPARK_ACP_V2 === '1',
      'Requires the v1 default and live agents',
    );
    test.setTimeout(420_000);
    await resetTestDatabase({ onboarded: true, connected: [provider] });
    const repo = chatRepo();
    const db = openTestDb();
    const marker = randomUUID();
    const proof = randomUUID();
    try {
      repo.commit('price.cjs', 'module.exports = cents => Math.floor(cents * 0.9);\n');
      repo.commit(
        'price.test.cjs',
        `const test=require('node:test'),assert=require('node:assert/strict'),price=require('./price.cjs');
test('regular',()=>assert.equal(price(100),90));
test('fractional',()=>assert.equal(price(101),91));
console.log('proof',require('node:crypto').createHash('sha256').update('${proof}').digest('hex'));`,
      );
      repo.commit('ticket.txt', `Round discounts to nearest cent. Tracking ID ${marker}`);
      await page.goto('/');
      await openSettingsTab(page, 'Chats & autonomy');
      await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
      const toggle = page.getByRole('switch', { name: 'ACP v2 preview', exact: true });
      await expect(toggle).not.toBeChecked();
      await toggle.click();
      await expect
        .poll(async () => (await (await page.request.get('/api/setup')).json()).profile.acpV2)
        .toBe(true);
      await page.keyboard.press('Escape');
      await linkedChat(page, repo);
      const prompts = [
        'Read ticket.txt and price.cjs with tools. Inspect git log --oneline -3 in Bash. Report the exact tracking ID and likely defect.',
        'Use the shell to run node --test price.test.cjs now. Report the exact 64-character proof printed by the test, and the failing case. Do not fix it yet.',
        'Use Spark tools to consult spark_guide for overview and providers. Summarize the two in one sentence each.',
        'Review the local change as a PR reviewer. Run git diff HEAD~2 HEAD and git status --short in Bash. Give the top finding with filename and expected vs actual cents.',
        'From conversation memory only, reply with the tracking ID and test proof from earlier. No tools this turn.',
      ];
      const hash = createHash('sha256').update(proof).digest('hex');
      const conversation =
        "select conversation_id from messages where role='user' and content like 'Read-only, no edits,%' order by created_at limit 1";
      for (const [index, prompt] of prompts.entries()) {
        const start = Date.now();
        const input = page.getByRole('textbox', { name: 'Message' });
        await input.fill(
          'Read-only, no edits, commits, publishing or external actions. Keep reply under 90 words. ' +
            prompt,
        );
        await input.press('Enter');
        await expect
          .poll(
            async () =>
              (
                await db.query(
                  `select count(*)::int n from runs where provider=$1 and status=$2 and conversation_id=(${conversation})`,
                  [provider, 'succeeded'],
                )
              ).rows[0].n,
            { timeout: 115000 },
          )
          .toBe(index + 1);
        await expect(page.locator('.msg.ai .mood').last()).toHaveText('done', { timeout: 10000 });
        const reply = page.locator('.msg.ai .md').last();
        await expect(reply).toBeVisible();
        console.log(
          provider,
          index + 1,
          Date.now() - start,
          (await reply.innerText()).slice(0, 350),
        );
        if (index === 0 || index === 4) await expect(reply).toContainText(marker);
        if (index === 1 || index === 4) await expect(reply).toContainText(hash);
        if (index === 3) await expect(reply).toContainText('price.cjs');
      }
      const log = await db.query(
        `select
          count(*) filter (where method='initialize' and direction='from_agent' and payload#>>'{result,protocolVersion}'='2')::int as v2,
          count(*) filter (where method='initialize' and direction='from_agent' and payload#>>'{result,protocolVersion}' is distinct from '2')::int as other,
          count(*) filter (where method='session/prompt' and direction='to_agent')::int as prompts,
          count(distinct payload#>>'{params,sessionId}') filter (where method='session/prompt' and direction='to_agent')::int as sessions
         from run_protocol_log where run_id in (select id from runs where conversation_id=(${conversation}))`,
      );
      expect(log.rows[0]).toMatchObject({ other: 0, prompts: 5, sessions: 1 });
      expect(log.rows[0].v2).toBeGreaterThanOrEqual(1);
      const calls = await db.query(
        `select r.tool_call_count as recorded, count(distinct l.payload #>> '{params,update,toolCallId}')::int as actual
         from runs r left join run_protocol_log l on l.run_id=r.id and l.method='session/update'
         and l.payload#>>'{params,update,sessionUpdate}'='tool_call_update'
         where r.conversation_id=(${conversation}) group by r.id order by r.created_at`,
      );
      console.log(provider, log.rows, calls.rows);
      expect(calls.rows).toHaveLength(5);
      for (const [index, row] of calls.rows.entries()) {
        expect(row.recorded).toBe(row.actual);
        if (index === 4) expect(row.actual).toBe(0);
        else expect(row.actual).toBeGreaterThan(0);
      }
    } finally {
      await db.end();
      repo.remove();
    }
  });
}

for (const provider of ['claude', 'codex'] as const) {
  test(`live ${provider} ACP v2 steers ahead of the queue`, async ({ page }, info) => {
    test.skip(!info.config.metadata.liveAcp, 'Requires live agents');
    await resetTestDatabase({ onboarded: true, connected: [provider] });
    const db = openTestDb();
    const steer = 'STEER-' + randomUUID(),
      queue = 'QUEUE-' + randomUUID();
    const initial =
      'Write a 650 word story about a lighthouse. No tools. If interrupted, stop and obey the new request immediately.';
    const prompts = async () =>
      (
        await db.query(
          `select r.id, r.status, r.acp_version, r.started_at, r.finished_at,
 l.payload::text like $1 as steer, l.payload::text like $2 as queued
 from runs r join run_protocol_log l on r.id=l.run_id
 where r.conversation_id=(select conversation_id from messages where role='user' and content=$3 limit 1)
 and l.direction='to_agent' and l.method='session/prompt' order by r.created_at,l.seq`,
          ['%' + steer + '%', '%' + queue + '%', initial],
        )
      ).rows;
    try {
      await page.goto('/');
      await openSettingsTab(page, 'Chats & autonomy');
      await page.locator('summary').filter({ hasText: 'Agent sessions' }).click();
      const toggle = page.getByRole('switch', { name: 'ACP v2 preview', exact: true });
      if (!(await toggle.isChecked())) await toggle.click();
      await expect
        .poll(async () => (await (await page.request.get('/api/setup')).json()).profile.acpV2)
        .toBe(true);
      await page.keyboard.press('Escape');
      await openChats(page);
      await page.getByRole('button', { name: 'New chat' }).first().click();
      const input = page.getByRole('textbox', { name: 'Message' });
      await send(page, initial);
      await expect
        .poll(async () => (await prompts())[0]?.status, { timeout: 60000 })
        .toBe('running');
      await send(page, 'Reply only with ' + queue);
      const pending = page
        .getByRole('list', { name: 'Queued messages' })
        .getByRole('listitem')
        .filter({ hasText: queue });
      await expect(pending).toBeVisible();
      expect(await prompts()).toHaveLength(1);
      await input.fill('Stop writing. Reply only with ' + steer);
      await expect(page.getByRole('button', { name: 'Queue message', exact: true })).toBeEnabled();
      const sent = page.waitForResponse((r) => r.url().endsWith('/queue/send-now'));
      await input.press('ControlOrMeta+Enter');
      expect((await (await sent).json()).outcome).toBe('steering');
      await expect
        .poll(async () => (await prompts()).find((row) => row.queued)?.status, { timeout: 90000 })
        .toBe('succeeded');
      const rows = await prompts();
      expect(rows.map((r) => [r.steer, r.queued, r.acp_version, r.status])).toEqual([
        [false, false, 2, 'succeeded'],
        [true, false, 2, 'succeeded'],
        [false, true, 2, 'succeeded'],
      ]);
      expect(rows[1].id).toBe(rows[0].id);
      expect(rows[2].id).not.toBe(rows[0].id);
      expect(rows[2].started_at.getTime()).toBeGreaterThanOrEqual(rows[0].finished_at.getTime());
      await expect(pending).toHaveCount(0);
      const replies = page.locator('.msg.ai');
      await expect(replies.first().locator('.md').last()).toContainText(steer);
      await expect(replies.last().locator('.md').last()).toContainText(queue);
    } finally {
      await db.end();
    }
  });
}
