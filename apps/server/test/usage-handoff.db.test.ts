import { randomUUID } from 'node:crypto';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import { recordAccount } from '../src/model-access/store.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { handoff, handoffState, resumeDue } from '../src/usage/handoff.ts';
import { bookmark, prepareBookmark } from '../src/usage/checkpoint.ts';
import { planUsage, recordPlanReport } from '../src/usage/plan-limits.ts';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';

let t: TestDb;
let lease: Lease;
let chat: string;
beforeEach(async () => {
  t = await createTestDb();
  for (const provider of ['claude', 'codex'] as const) {
    await connectCliProvider(t, provider);
    await recordAccount(t.db, t.workspaceId, provider, {
      kind: 'account',
      label: 'Demo',
      plan: 'max',
    });
  }
  chat = randomUUID();
  await createConversation(t.db, t.workspaceId, chat);
  await updateChatSettings(t.db, chat, {
    provider: 'claude',
    agentMode: 'auto',
    level: 'hands-off',
  });
  await sendUserMessage(
    t.db,
    chat,
    { id: randomUUID(), content: 'Inspect the receipt', source: 'ui' },
    { provider: 'claude', agentMode: 'auto', permission: 'do', level: 'hands-off' },
  );
  lease = (await claimNextJob(t.db, 60))!;
});
afterEach(async () => {
  await t.cleanup();
});
const state = () => handoffState(t.db, t.workspaceId, lease.runId);
const act = (action: Parameters<typeof handoff>[3]) =>
  handoff(t.db, t.workspaceId, lease.runId, action);
const report = (used: number, resetsAt: Date, now = new Date()) =>
  recordPlanReport(
    t.db,
    t.workspaceId,
    'claude',
    { windows: [{ window: 'five_hour', resetsAt, used, limited: used >= 1 }], extraUsage: null },
    now,
  );
async function exhaust() {
  await bookmark(t.db, lease, 'exhausted');
  await t.db.query("UPDATE runs SET status='failed',finished_at=now() WHERE id=$1", [lease.runId]);
  await t.db.query("UPDATE jobs SET status='failed' WHERE run_id=$1", [lease.runId]);
}
it('does not forecast or schedule a reset without a reported cap, even with automatic handoff enabled', async () => {
  await t.db.query("UPDATE conversations SET usage_handoff_from='claude' WHERE id=$1", [chat]);
  await prepareBookmark(t.db, lease, t.workspaceId, 'claude');
  expect(await state()).toMatchObject({ reason: null, reset: null, waiting: false });
  await expect(act('auto')).rejects.toThrow();
  await exhaust();
  expect(await state()).toMatchObject({ reason: 'exhausted', reset: null, backup: 'codex' });
  await expect(act('wait')).rejects.toThrow();
});

it('uses the consumption slope, ignores a different window, saves on spikes and deduplicates the final save', async () => {
  const reset = new Date(Date.now() + 3600000);
  await report(0.7, reset, new Date(Date.now() - 600000));
  await report(0.81, reset);
  await prepareBookmark(t.db, lease, t.workspaceId, 'claude');
  expect(await state()).toMatchObject({ reason: 'pace' });
  await report(0.94, new Date(reset.getTime() + 60000));
  expect((await planUsage(t.db, t.workspaceId))[0]?.windows[0]?.estimatedLimitAt).toBeUndefined();
  await t.db.query('DELETE FROM usage_checkpoints');
  await prepareBookmark(t.db, lease, t.workspaceId, 'claude');
  expect(await state()).toMatchObject({ reason: 'near' });
  await exhaust();
  expect(await state()).toMatchObject({ reason: 'exhausted', backup: 'codex' });
});
it('requires opt-in, allows only one continuation even on two simultaneous clicks', async () => {
  await exhaust();
  await expect(act('auto')).rejects.toThrow();
  const results = await Promise.allSettled([act('switch'), act('switch')]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const rows = await t.db.query('SELECT provider,agent_mode FROM runs WHERE continues_run_id=$1', [
    lease.runId,
  ]);
  expect(rows.rows).toEqual([{ provider: 'codex', agent_mode: 'agent' }]);
});
it('declines stale and cancelled requests', async () => {
  await exhaust();
  await t.db.query('UPDATE runs SET cancel_requested_at=now() WHERE id=$1', [lease.runId]);
  await expect(act('switch')).rejects.toThrow();
  await t.db.query('UPDATE runs SET cancel_requested_at=NULL WHERE id=$1', [lease.runId]);
  await sendUserMessage(
    t.db,
    chat,
    { id: randomUUID(), content: 'Hold on', source: 'ui' },
    { provider: 'claude' },
  );
  await expect(act('switch')).rejects.toThrow();
});
it('waits for reset, supports cancelling, and resumes only once', async () => {
  await report(1, new Date(Date.now() + 60000));
  await exhaust();
  await act('wait');
  await act('cancel');
  expect(await state()).toMatchObject({ waiting: false });
  await act('wait');
  await t.db.query("UPDATE usage_checkpoints SET resume_at=now()-interval '1 minute'");
  await t.db.query("UPDATE provider_plan_limits SET resets_at=now()-interval '1 minute'");
  await resumeDue(t.db);
  await resumeDue(t.db);
  expect(
    (await t.db.query('SELECT provider FROM runs WHERE continues_run_id=$1', [lease.runId])).rows,
  ).toEqual([{ provider: 'claude' }]);
});

it('refuses a target with API billing and rolls back if the permission posture changed', async () => {
  await exhaust();
  await t.db.query(
    "UPDATE provider_model_access SET account_kind='api_key' WHERE provider='codex'",
  );
  expect(await state()).toMatchObject({ backup: null });
  await expect(act('switch')).rejects.toThrow();
  await t.db.query(
    "UPDATE provider_model_access SET account_kind='account' WHERE provider='codex'",
  );
  await updateChatSettings(t.db, chat, { agentMode: 'plan' });
  await expect(act('automatic')).rejects.toThrow();
  expect(await state()).toMatchObject({ automatic: null });
});
it('remembers one direction, rejects recursive automatic switches and allows revocation', async () => {
  await exhaust();
  await act('automatic');
  expect(await state()).toMatchObject({ automatic: 'claude' });
  const next = await claimNextJob(t.db, 60);
  lease = next!;
  await exhaust();
  await expect(act('auto')).rejects.toThrow();
  await act('disable');
  expect(await state()).toMatchObject({ automatic: null });
});
