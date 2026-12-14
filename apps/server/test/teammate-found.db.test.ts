import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  workflowScheduleSchema,
  workflowTriggersSchema,
  type AttentionList,
  type Teammate,
  type TeammateList,
  type TeammateView,
  type WorkflowRunSource,
} from '@spark-outpost/contracts';
import {
  finishWorkflowRun,
  insertWorkflowRun,
  recordReport,
  settleStep,
  startStep,
} from '../src/crew-flows/run-records.ts';
import { saveSchedule } from '../src/crew-flows/schedule-records.ts';
import { saveTriggers } from '../src/crew-flows/trigger-records.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark, step, useWorkflowsDir } from './crew-workflow-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';

const CHECK = 'morning-check';

let t: TestDb;
let client: ReturnType<typeof localClient>;
let pip: Teammate;
let wren: Teammate;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  t = await createTestDb();
  dropWorkflows = await useWorkflowsDir();
  client = localClient(createTestApp(t));
  await connectCliProvider(t, 'claude');
  pip = await newSpark(t, 'Pip');
  wren = await newSpark(t, 'Wren');
});

afterEach(async () => {
  await t.cleanup();
  await dropWorkflows();
});

async function viewOf(spark: Teammate): Promise<TeammateView> {
  const listed = (await client.get('/api/teammates').expect(200)).body as TeammateList;
  return listed.teammates.find((teammate) => teammate.id === spark.id)!;
}

async function scheduled(workflowId: string, quiet: boolean): Promise<void> {
  const schedule = workflowScheduleSchema.parse({
    enabled: true,
    every: 2,
    unit: 'hours',
    anchor: '2026-12-01',
    projectId: null,
  });
  await saveSchedule(t.db, t.workspaceId, workflowId, schedule, new Date());
  await saveTriggers(t.db, t.workspaceId, workflowId, {
    ...workflowTriggersSchema.parse({}),
    quietWhenClean: quiet,
  });
}

interface CheckRun {
  conversationId: string;
  runId: string;
  workflowRunId: string;
}

interface CheckOptions {
  workflowId?: string;
  source?: WorkflowRunSource;
  conversationId?: string;
  others?: Teammate[];
}

async function checkRan(spark: Teammate, options: CheckOptions = {}): Promise<CheckRun> {
  const chat = options.conversationId
    ? await laterTurn(options.conversationId)
    : await startChat(t, 'Scheduled check');
  const workflowRunId = randomUUID();
  const workflowId = options.workflowId ?? CHECK;
  await insertWorkflowRun(t.db, {
    id: workflowRunId,
    workspaceId: t.workspaceId,
    workflow: {
      id: workflowId,
      name: 'Morning check',
      steps: [
        step('look', spark.id),
        ...(options.others ?? []).map((other) =>
          step(`also-${other.name.toLowerCase()}`, other.id),
        ),
      ],
    },
    kind: 'run',
    source: options.source ?? 'schedule',
    conversationId: chat.conversationId,
    runId: chat.runId,
    message: 'Look for trouble',
    continues: false,
  });
  await t.db.query(
    `UPDATE runs SET status = 'succeeded', started_at = now(), finished_at = now() WHERE id = $1`,
    [chat.runId],
  );
  await finishWorkflowRun(t.db, workflowRunId, 'succeeded', null);
  return { ...chat, workflowRunId };
}

async function laterTurn(conversationId: string) {
  const messageId = randomUUID();
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: messageId, content: 'Scheduled check again' },
    { provider: 'fake' },
  );
  return { conversationId, runId: sent.run.id, messageId };
}

async function said(check: CheckRun, stepId: string, note: string): Promise<void> {
  await startStep(t.db, check.workflowRunId, stepId, check.runId);
  await settleStep(t.db, check.workflowRunId, stepId, 'succeeded', note);
}

async function reported(check: CheckRun, messageId: string = randomUUID()): Promise<void> {
  expect(await recordReport(t.db, check.workflowRunId, { messageId, note: 'Report' })).toBe(true);
}

async function found(check: CheckRun, messageId?: string): Promise<void> {
  await said(check, 'look', '[High] One finding');
  await reported(check, messageId);
}

async function finishTurn(runId: string): Promise<void> {
  await t.db.query(
    `UPDATE runs SET status = 'succeeded', started_at = now(), finished_at = now() WHERE id = $1`,
    [runId],
  );
}

async function attentionKinds(): Promise<{ kind: string; blocking: boolean }[]> {
  const listed = (await client.get('/api/attention').expect(200)).body as AttentionList;
  return listed.items.map((item) => ({ kind: item.kind, blocking: item.blocking }));
}

describe('a Spark’s unread findings', () => {
  it('counts a quiet scheduled check whose latest run found something', async () => {
    await scheduled(CHECK, true);
    await found(await checkRan(pip));

    expect(await viewOf(pip)).toMatchObject({ foundSomething: 1, state: 'idle', needsYou: 0 });
    expect(await viewOf(wren)).toMatchObject({ foundSomething: 0 });
  });

  it('never adds a blocking attention item', async () => {
    await scheduled(CHECK, true);
    await found(await checkRan(pip));

    expect((await attentionKinds()).filter((item) => item.blocking)).toEqual([]);
  });

  it('is zero when the check found nothing, is not quiet or has no schedule', async () => {
    await scheduled(CHECK, true);
    await checkRan(pip);
    expect((await viewOf(pip)).foundSomething).toBe(0);

    await scheduled('loud-check', false);
    await found(await checkRan(pip, { workflowId: 'loud-check' }));
    expect((await viewOf(pip)).foundSomething).toBe(0);

    await saveTriggers(t.db, t.workspaceId, 'one-off', {
      ...workflowTriggersSchema.parse({}),
      quietWhenClean: true,
    });
    await found(await checkRan(pip, { workflowId: 'one-off', source: 'manual' }));
    expect((await viewOf(pip)).foundSomething).toBe(0);
  });

  it('clears when the chat is opened', async () => {
    await scheduled(CHECK, true);
    const check = await checkRan(pip);
    await found(check);

    await client.send('post', `/api/conversations/${check.conversationId}/seen`).expect(204);

    expect((await viewOf(pip)).foundSomething).toBe(0);
  });

  it('clears when the finished run’s item is read, set aside or dismissed', async () => {
    await scheduled(CHECK, true);
    for (const mark of ['read', 'set-aside', 'dismiss']) {
      const check = await checkRan(pip);
      await found(check);
      expect((await viewOf(pip)).foundSomething).toBe(1);

      await client.send('post', `/api/attention/run-done:${check.runId}/${mark}`).expect(204);

      expect((await viewOf(pip)).foundSomething).toBe(0);
    }
  });

  it('clears when the report’s own later turn in that chat is read', async () => {
    await scheduled(CHECK, true);
    const check = await checkRan(pip);
    const report = await laterTurn(check.conversationId);
    await found(check, report.messageId);
    await finishTurn(report.runId);
    expect((await viewOf(pip)).foundSomething).toBe(1);

    await client.send('post', `/api/attention/run-done:${report.runId}/read`).expect(204);

    expect((await viewOf(pip)).foundSomething).toBe(0);
  });

  it('stays when an ordinary turn that started during the check is read', async () => {
    await scheduled(CHECK, true);
    const check = await checkRan(pip);
    const ordinary = await laterTurn(check.conversationId);
    await finishTurn(ordinary.runId);
    await found(check);

    await client.send('post', `/api/attention/run-done:${ordinary.runId}/read`).expect(204);

    expect((await viewOf(pip)).foundSomething).toBe(1);
  });

  it('credits only the Spark whose step found something, not a clean or a skipped one', async () => {
    const bolt = await newSpark(t, 'Bolt');
    await scheduled(CHECK, true);
    const check = await checkRan(pip, { others: [wren, bolt] });
    await said(check, 'also-wren', 'No findings.');
    await settleStep(t.db, check.workflowRunId, 'also-bolt', 'skipped', null);
    await found(check);

    expect((await viewOf(pip)).foundSomething).toBe(1);
    expect((await viewOf(wren)).foundSomething).toBe(0);
    expect((await viewOf(bolt)).foundSomething).toBe(0);
  });

  it('does not turn an old clean report into a finding when quiet reporting is turned on', async () => {
    await scheduled(CHECK, false);
    const check = await checkRan(pip);
    await said(check, 'look', 'No findings.');
    await reported(check);
    expect((await viewOf(pip)).foundSomething).toBe(0);

    await scheduled(CHECK, true);

    expect((await viewOf(pip)).foundSomething).toBe(0);
  });

  it('follows the latest run: a later clean run of the same check clears it', async () => {
    await scheduled(CHECK, true);
    const first = await checkRan(pip);
    await found(first);
    await t.db.query(
      `UPDATE workflow_runs SET started_at = now() - interval '2 hours' WHERE id = $1`,
      [first.workflowRunId],
    );

    await checkRan(pip, { conversationId: first.conversationId });

    expect((await viewOf(pip)).foundSomething).toBe(0);
  });

  it('counts each check once and counts a Check now run like a scheduled one', async () => {
    await scheduled(CHECK, true);
    await scheduled('evening-check', true);
    await found(await checkRan(pip));
    await found(await checkRan(pip, { workflowId: 'evening-check', source: 'manual' }));

    expect((await viewOf(pip)).foundSomething).toBe(2);
  });

  it('leaves the state to the real states: a waiting card still reads Needs you', async () => {
    await scheduled(CHECK, true);
    await found(await checkRan(pip));
    const chat = await startChat(t, '@Pip review parseDate');
    await t.db.query(`UPDATE conversations SET teammate_id = $2 WHERE id = $1`, [
      chat.conversationId,
      pip.id,
    ]);
    await t.db.query(`UPDATE runs SET status = 'awaiting_approval' WHERE id = $1`, [chat.runId]);
    await t.db.query(
      `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash, options,
         status)
       VALUES ($1, $2, 'call-found', 'execute', 'Run tests', '{"command":"pnpm test"}',
         'sha256:spark-found', '[]', 'pending')`,
      [randomUUID(), chat.runId],
    );

    expect(await viewOf(pip)).toMatchObject({ state: 'needs_you', needsYou: 1, foundSomething: 1 });
  });

  it('ignores a finding in an archived chat', async () => {
    await scheduled(CHECK, true);
    const check = await checkRan(pip);
    await found(check);
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [
      check.conversationId,
    ]);

    expect((await viewOf(pip)).foundSomething).toBe(0);
  });
});
