import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  workflowTriggersSchema,
  type AttentionItem,
  type AttentionList,
  type Run,
  type WorkflowRun,
} from '@spark-outpost/contracts';
import { previousRunsFor, cleanLaneRunsToday } from '../src/crew-flows/previous-runs.ts';
import { insertWorkflowRun, workflowRunForTurn } from '../src/crew-flows/run-records.ts';
import { PREVIOUS_RUNS_INTRO } from '../src/crew-flows/step-prompt.ts';
import { saveTriggers } from '../src/crew-flows/trigger-records.ts';
import { turnObservations } from '../src/persistence/observations.ts';
import { pushKeys } from '../src/remote/push-keys.ts';
import { startPushNotifier, type PushNotifier } from '../src/remote/push-notifier.ts';
import type { PushDelivery } from '../src/remote/push-send.ts';
import { saveRemoteHostname, saveRemoteSwitches } from '../src/remote/store.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { createTestApp, localClient } from './app-support.ts';
import { everyHalfHour, finishRun, FLOW, runsOf, schedulerClock } from './crew-schedule-support.ts';
import { newSpark, saveFlow, step, stepReply, useWorkflowsDir } from './crew-workflow-support.ts';
import { createTestDb, eventually, startChat, type TestDb } from './support.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';
import type { Worker } from '../src/workflow/worker.ts';

let t: TestDb;
let client: ReturnType<typeof localClient>;
let dropWorkflows: () => Promise<void>;
let clock: ReturnType<typeof schedulerClock>;
let harness: Worker | null = null;

beforeEach(async () => {
  t = await createTestDb();
  dropWorkflows = await useWorkflowsDir();
  await connectAgents(t);
  client = localClient(createTestApp(t));
  const pip = await newSpark(t, 'Pip');
  await saveFlow(t, FLOW, [step('check', pip.id)]);
  clock = schedulerClock(t, new Date(Date.now() - 5 * 60 * 60_000));
  await clock.save(everyHalfHour({ from: '00:00', to: null }));
});

afterEach(async () => {
  await harness?.stop();
  harness = null;
  await t.cleanup();
  await dropWorkflows();
});

async function quiet(on = true): Promise<void> {
  await saveTriggers(t.db, t.workspaceId, FLOW, {
    ...workflowTriggersSchema.parse({}),
    quietWhenClean: on,
  });
}

async function nextTick(): Promise<WorkflowRun> {
  await clock.checkAt(new Date(clock.deps.now().getTime() + 30 * 60_000));
  const [run] = await runsOf(t);
  expect(run?.source).toMatch(/^(schedule|catch_up)$/);
  return run!;
}

async function settleTick(
  run: WorkflowRun,
  status: 'succeeded' | 'failed' = 'succeeded',
  note: string | null = 'No findings.',
): Promise<void> {
  await t.db.query(
    `UPDATE workflow_run_steps SET state = $2, note = $3, finished_at = now()
     WHERE workflow_run_id = $1`,
    [run.id, status, note],
  );
  await finishRun(t, run, status);
}

async function report(run: WorkflowRun): Promise<void> {
  await t.db.query(`UPDATE workflow_runs SET report_message_id = $2 WHERE id = $1`, [
    run.id,
    randomUUID(),
  ]);
}

async function items(): Promise<AttentionItem[]> {
  return ((await client.get('/api/attention').expect(200)).body as AttentionList).items;
}

async function keys(): Promise<string[]> {
  return (await items()).map((item) => item.key);
}

describe('a quiet scheduled run that finds nothing', { timeout: 60_000 }, () => {
  it('is a workflow-lane run that raises no update, while a failed tick still does', async () => {
    await quiet();
    const clean = await nextTick();
    expect((await loadRunInput(t.db, clean.runId!)).workflowLane).toBe(true);
    await settleTick(clean);
    expect(await keys()).not.toContain(`run-done:${clean.runId}`);

    const failed = await nextTick();
    await settleTick(failed, 'failed', null);
    expect(await keys()).toContain(`run-failed:${failed.runId}`);

    const later = await nextTick();
    await settleTick(later);
    const after = await keys();
    expect(after).toContain(`run-failed:${failed.runId}`);
    expect(after).not.toContain(`run-done:${later.runId}`);
  });

  it('still raises an update for a tick that sent a report, and for any tick when quiet is off', async () => {
    await quiet();
    const found = await nextTick();
    await settleTick(found, 'succeeded', '[High] The deploy is stuck');
    await report(found);
    expect(await keys()).toContain(`run-done:${found.runId}`);

    await quiet(false);
    const loud = await nextTick();
    await settleTick(loud);
    expect(await keys()).toContain(`run-done:${loud.runId}`);
  });

  it('leaves the chat’s own earlier turn as it was, without a schedule summary', async () => {
    await quiet();
    const first = await nextTick();
    await settleTick(first);
    const chat = first.conversationId!;
    const sent = await sendUserMessage(
      t.db,
      chat,
      { id: randomUUID(), content: 'Hi' },
      { provider: 'fake' },
      t.workspaceId,
    );
    const own = sent.run.id;
    await t.db.query(
      `UPDATE runs SET status = 'succeeded', started_at = now(), finished_at = now() WHERE id = $1`,
      [own],
    );
    await settleTick(await nextTick());

    const item = (await items()).find((one) => one.key === `run-done:${own}`);
    expect(item).toBeDefined();
    expect(item?.schedule ?? null).toBeNull();
  });
});

describe(
  'the chat’s runs mark a quiet clean tick so the chat can fold it',
  { timeout: 60_000 },
  () => {
    it('marks a clean quiet tick only, on the chat and on the live runs slice', async () => {
      await quiet();
      const clean = await nextTick();
      const chat = clean.conversationId!;
      const marks = async (path: string) => {
        const { runs } = (await client.get(path).expect(200)).body as { runs: Run[] };
        return Object.fromEntries(runs.map((run) => [run.id, run.quietTick ?? null]));
      };
      const paths = [`/api/conversations/${chat}`, `/api/conversations/${chat}/runs`];
      expect((await marks(paths[1]!))[clean.runId!]).toBeNull();
      await settleTick(clean);
      const found = await nextTick();
      await settleTick(found, 'succeeded', '[High] The deploy is stuck');
      await report(found);
      const failed = await nextTick();
      await settleTick(failed, 'failed', null);

      const tick = { workflowId: FLOW, workflowName: clean.workflowName };
      for (const path of paths) {
        const seen = await marks(path);
        expect(seen[clean.runId!]).toEqual(tick);
        expect(seen[found.runId!]).toBeNull();
        expect(seen[failed.runId!]).toBeNull();
      }

      await quiet(false);
      expect((await marks(paths[1]!))[clean.runId!]).toBeNull();
    });
  },
);

describe('a workflow the user started with @ in their own turn', { timeout: 60_000 }, () => {
  it('still raises an update when the workflow is quiet and sent no report', async () => {
    await quiet();
    const own = await startChat(t, '@pre-pr-review');
    const workflow = (await workflowRunForTurn(t.db, (await nextTick()).runId!))!.workflow;
    await insertWorkflowRun(t.db, {
      id: randomUUID(),
      workspaceId: t.workspaceId,
      workflow,
      kind: 'run',
      source: 'mention',
      conversationId: own.conversationId,
      runId: own.runId,
      message: '',
      continues: true,
    });
    await t.db.query(
      `UPDATE runs SET status = 'succeeded', started_at = now(), finished_at = now() WHERE id = $1`,
      [own.runId],
    );
    await t.db.query(`UPDATE workflow_runs SET status = 'succeeded' WHERE run_id = $1`, [
      own.runId,
    ]);
    expect(await keys()).toContain(`run-done:${own.runId}`);
  });
});

describe('a phone push for a quiet clean tick', { timeout: 60_000 }, () => {
  let notifier: PushNotifier;
  let sent: PushDelivery[];

  beforeEach(async () => {
    sent = [];
    const secrets = memorySecretStore({
      'remote:push': JSON.stringify({ publicKey: 'BPublic', privateKey: 'private' }),
    });
    notifier = startPushNotifier(
      {
        db: t.db,
        workspaceId: t.workspaceId,
        keys: pushKeys(secrets, () => {
          throw new Error('The test keys are already saved.');
        }),
        focus: { focusedClients: () => [] },
        send: async (delivery) => {
          sent.push(delivery);
          return { outcome: 'sent', status: null, reason: null };
        },
        held: () => false,
      },
      { since: new Date(Date.now() - 60_000), batchMs: 60_000 },
    );
    await saveRemoteHostname(t.db, t.workspaceId, 'mac.tail1234.ts.net');
    await saveRemoteSwitches(t.db, t.workspaceId, { notifications: true, notifyUpdates: true });
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Pixel', $3)`,
      [device, t.workspaceId, randomUUID().replaceAll('-', '').padEnd(64, '0')],
    );
    await t.db.query(
      `INSERT INTO remote_push_subscriptions
         (id, workspace_id, device_id, endpoint, p256dh, auth, hostname, server_key)
       VALUES ($1, $2, $3, 'https://fcm.googleapis.com/fcm/send/pixel', 'p256dh', 'auth',
         'mac.tail1234.ts.net', 'BPublic')`,
      [randomUUID(), t.workspaceId, device],
    );
  });

  afterEach(async () => {
    await notifier.stop();
  });

  async function changed(run: WorkflowRun): Promise<void> {
    notifier.changed({ kind: 'run', conversationId: run.conversationId!, runId: run.runId! });
    await notifier.settled();
  }

  it('sends nothing for a clean tick and Failed for a failed one', async () => {
    await quiet();
    const clean = await nextTick();
    await settleTick(clean);
    await changed(clean);
    expect(sent).toEqual([]);

    const failed = await nextTick();
    await settleTick(failed, 'failed', null);
    await changed(failed);
    expect(sent.map((delivery) => JSON.parse(delivery.payload).body)).toEqual(['Failed']);
  });
});

describe('earlier runs passed to a scheduled step', { timeout: 60_000 }, () => {
  it('lists the last five, oldest first, with finding lines only, and counts as a work-data read', async () => {
    await quiet();
    const notes = [
      'No findings.',
      'Working notes nobody needs\n[High] Ticket ABC-1 sat in Review for 3 days',
      'No findings.',
      'Long reply\n[Low] A flaky test\n[Medium] Disk is 90% full',
      'No findings.',
      'No findings.',
    ];
    const earlier: WorkflowRun[] = [];
    for (const note of notes) {
      const run = await nextTick();
      await settleTick(run, 'succeeded', note);
      earlier.push(run);
    }
    const failed = await nextTick();
    await settleTick(failed, 'failed', 'Full failure text that must not appear');
    const current = await nextTick();
    const turn = (await workflowRunForTurn(t.db, current.runId!))!;

    const lines = await previousRunsFor({
      db: t.db,
      workspaceId: t.workspaceId,
      turnRunId: current.runId!,
      turn,
    });

    const time = (run: WorkflowRun) => `${run.startedAt.slice(0, 16).replace('T', ' ')} UTC`;
    expect(lines).toEqual([
      `${time(earlier[2]!)}: finished with no findings.`,
      `${time(earlier[3]!)}: finished with 2 findings:`,
      '[Low] A flaky test (check)',
      '[Medium] Disk is 90% full (check)',
      `${time(earlier[4]!)}: finished with no findings.`,
      `${time(earlier[5]!)}: finished with no findings.`,
      `${time(failed)}: stopped before it finished.`,
    ]);
    expect(lines.join('\n')).not.toMatch(/Long reply|Full failure|ABC-1/);

    const child = randomUUID();
    await t.db.query(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, parent_run_id, role)
       SELECT $1, conversation_id, user_message_id, 'fake', 'running', id, 'spark'
       FROM runs WHERE id = $2`,
      [child, current.runId],
    );
    expect(await turnObservations(t.db, child)).toEqual([
      {
        source: 'private_data',
        label: `private work data (earlier runs of workflow Flow ${FLOW})`,
      },
    ]);
  });

  it('passes nothing and records no read for the first tick or a run not started by a schedule', async () => {
    await quiet();
    const first = await nextTick();
    const turn = (await workflowRunForTurn(t.db, first.runId!))!;
    const ask = { db: t.db, workspaceId: t.workspaceId, turnRunId: first.runId!, turn };
    expect(await previousRunsFor(ask)).toEqual([]);
    await settleTick(first);

    const manual = await startChat(t, 'Run it');
    const asManual = { ...turn, run: { ...turn.run, source: 'manual' as const, id: randomUUID() } };
    expect(await previousRunsFor({ ...ask, turnRunId: manual.runId, turn: asManual })).toEqual([]);
    expect(await turnObservations(t.db, first.runId!)).toEqual([]);
    expect(await turnObservations(t.db, manual.runId)).toEqual([]);
  });

  it('counts today’s clean quiet runs for the chat line', async () => {
    await quiet();
    const runs: WorkflowRun[] = [];
    for (let index = 0; index < 3; index += 1) {
      const run = await nextTick();
      await settleTick(run);
      runs.push(run);
    }
    await report(runs[1]!);
    const turn = (await workflowRunForTurn(t.db, runs[2]!.runId!))!;
    const dayStart = new Date().setHours(0, 0, 0, 0);
    const today = runs.filter(
      (run, index) => index !== 1 && Date.parse(run.startedAt) >= dayStart,
    ).length;
    expect(await cleanLaneRunsToday(t.db, turn)).toBe(today);
  });
});

describe('a scheduled step on a real turn', { timeout: 120_000 }, () => {
  const settledRun = (id: string) =>
    eventually(async () => {
      const run = (await runsOf(t)).find((one) => one.id === id);
      return run && run.status !== 'running' ? run : null;
    }, 60_000);

  it('gets the earlier ticks in its prompt, and a run started with Run does not', async () => {
    await quiet();
    harness = startTurnWorker(t);
    const first = await settledRun((await nextTick()).id);
    expect(await stepReply(t, first, 'check')).not.toContain(PREVIOUS_RUNS_INTRO);

    const second = await settledRun((await nextTick()).id);
    const reply = await stepReply(t, second, 'check');
    expect(reply).toContain(PREVIOUS_RUNS_INTRO);
    expect(reply).toContain(`${first.startedAt.slice(0, 16).replace('T', ' ')} UTC: finished`);

    const started = await client
      .send('post', `/api/workflows/${FLOW}/runs`, { conversationId: first.conversationId })
      .expect(201);
    const manual = await settledRun((started.body as WorkflowRun).id);
    expect(manual.source).toBe('manual');
    expect(await stepReply(t, manual, 'check')).not.toContain(PREVIOUS_RUNS_INTRO);
  });
});
