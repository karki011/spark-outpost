import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SPARK_JOB_WORKFLOW_ID,
  workflowTriggersSchema,
  type AttentionList,
  type RunStatus,
  type Teammate,
  type TeammateList,
  type TeammateView,
  type WorkflowRun,
  type WorkflowRunSource,
} from '@spark-outpost/contracts';
import { insertWorkflowRun } from '../src/crew-flows/run-records.ts';
import { saveTriggers } from '../src/crew-flows/trigger-records.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { insertChildRun } from '../src/persistence/orchestrations.ts';
import { recoverExpiredLeases } from '../src/workflow/recovery.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark, saveFlow, step, useWorkflowsDir } from './crew-workflow-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';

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

async function setStatus(runId: string, status: RunStatus): Promise<void> {
  const finished = status === 'succeeded' || status === 'failed';
  await t.db.query(
    `UPDATE runs SET status = $2, started_at = now(),
       finished_at = CASE WHEN $3 THEN now() END WHERE id = $1`,
    [runId, status, finished],
  );
}

async function linkedChat(spark: Teammate, content: string) {
  const conversationId = randomUUID();
  await client
    .send('put', `/api/conversations/${conversationId}/teammate`, { teammateId: spark.id })
    .expect(200);
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content },
    { provider: 'fake' },
  );
  await setStatus(sent.run.id, 'running');
  return { conversationId, runId: sent.run.id };
}

async function runningChat(content: string) {
  const chat = await startChat(t, content);
  await setStatus(chat.runId, 'running');
  return chat;
}

async function handOff(
  parentRunId: string,
  spark: Teammate,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const lease = await insertChildRun(
    t.db,
    {
      parentRunId,
      role: 'spark',
      stepIndex: 0,
      attempt: 1,
      agentLabel: `${spark.name} · Code reviewer`,
      provider: 'fake',
      model: null,
      effort: null,
      mode: 'chat',
      level: 'hands-off',
      prompt: 'review',
      route: { name: spark.name, spark: { id: spark.id, role: spark.role, only: true, ...extra } },
    },
    30,
  );
  await setStatus(lease.runId, 'running');
  return lease.runId;
}

async function raiseCard(runId: string): Promise<string> {
  const id = randomUUID();
  await setStatus(runId, 'awaiting_approval');
  await t.db.query(
    `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash, options,
       status)
     VALUES ($1, $2, $3, 'execute', 'Run tests', '{"command":"pnpm test"}',
       'sha256:spark-state', '[]', 'pending')`,
    [id, runId, `call-${id}`],
  );
  return id;
}

async function attentionKeys(): Promise<string[]> {
  const listed = (await client.get('/api/attention').expect(200)).body as AttentionList;
  return listed.items.map((item) => item.key);
}

const MORNING_CHECK = { id: 'morning-check', name: 'Morning check', stepId: 'look' };

async function workflowStep(source: WorkflowRunSource, spark: Teammate, flow = MORNING_CHECK) {
  const chat = await runningChat(`Run from ${source}`);
  const workflowRunId = randomUUID();
  await insertWorkflowRun(t.db, {
    id: workflowRunId,
    workspaceId: t.workspaceId,
    workflow: { id: flow.id, name: flow.name, steps: [step(flow.stepId, spark.id)] },
    kind: 'run',
    source,
    conversationId: chat.conversationId,
    runId: chat.runId,
    message: 'Look at this',
    continues: false,
  });
  const runId = await handOff(chat.runId, spark, { step: flow.stepId });
  await t.db.query('UPDATE workflow_run_steps SET run_id = $2 WHERE workflow_run_id = $1', [
    workflowRunId,
    runId,
  ]);
  return { ...chat, stepRunId: runId };
}

describe('a Spark’s state counts work handed to it', () => {
  it('is Working while an @Spark job runs in a chat that is not linked to it', async () => {
    const chat = await runningChat('@Pip review parseDate');
    const jobId = await handOff(chat.runId, pip);

    expect(await viewOf(pip)).toMatchObject({
      state: 'working',
      running: 1,
      needsYou: 0,
      chatCount: 0,
      workingIn: [
        {
          runId: jobId,
          conversationId: chat.conversationId,
          conversationTitle: '@Pip review parseDate',
          projectName: null,
          workflowName: null,
          kind: 'job',
        },
      ],
    });
    expect(await viewOf(wren)).toMatchObject({ state: 'idle', running: 0, workingIn: [] });
  });

  it('counts two jobs at once, newest first', async () => {
    const first = await runningChat('@Pip review the parser');
    const firstJob = await handOff(first.runId, pip);
    const second = await runningChat('@Pip review the lexer');
    const secondJob = await handOff(second.runId, pip);
    await t.db.query(`UPDATE runs SET created_at = now() - interval '1 minute' WHERE id = $1`, [
      firstJob,
    ]);

    const view = await viewOf(pip);

    expect(view).toMatchObject({ state: 'working', running: 2 });
    expect(view.workingIn.map((work) => work.runId)).toEqual([secondJob, firstJob]);
  });

  it('needs you while two jobs run, with both still counted as running', async () => {
    const first = await runningChat('@Pip review the parser');
    const firstJob = await handOff(first.runId, pip);
    const second = await runningChat('@Pip review the lexer');
    await handOff(second.runId, pip);
    await raiseCard(firstJob);

    expect(await viewOf(pip)).toMatchObject({ state: 'needs_you', running: 2, needsYou: 1 });
  });

  it('goes back to idle after a job succeeds and shows a failed job as failed', async () => {
    const chat = await runningChat('@Pip review parseDate');
    const jobId = await handOff(chat.runId, pip);
    await setStatus(jobId, 'succeeded');
    await setStatus(chat.runId, 'succeeded');
    expect(await viewOf(pip)).toMatchObject({ state: 'idle', running: 0, workingIn: [] });

    const again = await runningChat('@Pip review it again');
    const failedJob = await handOff(again.runId, pip);
    await setStatus(failedJob, 'failed');
    expect(await viewOf(pip)).toMatchObject({ state: 'failed', running: 0 });
  });

  it('names a scheduled check and a workflow step with their workflow', async () => {
    const check = await workflowStep('schedule', pip);
    const manual = await workflowStep('manual', wren);

    expect((await viewOf(pip)).workingIn).toEqual([
      {
        runId: check.stepRunId,
        conversationId: check.conversationId,
        conversationTitle: 'Run from schedule',
        projectName: null,
        workflowName: 'Morning check',
        kind: 'check',
      },
    ]);
    expect(await viewOf(pip)).toMatchObject({ state: 'working', running: 1 });
    expect((await viewOf(wren)).workingIn).toMatchObject([
      { runId: manual.stepRunId, workflowName: 'Morning check', kind: 'step' },
    ]);
  });

  it('calls one job handed over by a chat’s agent a job, with no workflow name', async () => {
    const job = await workflowStep('agent', pip, {
      id: SPARK_JOB_WORKFLOW_ID,
      name: pip.name,
      stepId: SPARK_JOB_WORKFLOW_ID,
    });

    expect((await viewOf(pip)).workingIn).toMatchObject([
      { runId: job.stepRunId, workflowName: null, kind: 'job' },
    ]);
  });

  it('counts a step in its own linked chat once, as the chat’s turn', async () => {
    const chat = await linkedChat(pip, 'Run my checks');
    await handOff(chat.runId, pip, { step: 'look' });

    const view = await viewOf(pip);

    expect(view).toMatchObject({ state: 'working', running: 1 });
    expect(view.workingIn).toMatchObject([{ runId: chat.runId, kind: 'chat' }]);
  });

  it('is not Working once restart recovery has ended a job that was left running', async () => {
    const chat = await runningChat('@Pip review parseDate');
    const jobId = await handOff(chat.runId, pip);
    expect((await viewOf(pip)).state).toBe('working');
    await t.db.query(
      `UPDATE jobs SET lease_expires_at = now() - interval '1 minute' WHERE run_id = $1`,
      [jobId],
    );

    expect(await recoverExpiredLeases(t.db)).toBe(1);

    expect(await viewOf(pip)).toMatchObject({ state: 'failed', running: 0, workingIn: [] });
  });

  it('leaves test runs and hidden crew chats out', async () => {
    const tried = await runningChat('Try Pip');
    await handOff(tried.runId, pip, { step: 'look', test: true });
    const hidden = await runningChat('Review a pull request');
    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [
      hidden.conversationId,
    ]);
    await handOff(hidden.runId, pip, { step: 'look', review: true });

    expect(await viewOf(pip)).toMatchObject({ state: 'idle', running: 0, workingIn: [] });
  });
});

describe('a Spark’s state agrees with the attention state', () => {
  it('gives a card on a child run to that run’s Spark, not the chat’s Spark', async () => {
    const chat = await linkedChat(pip, 'Ask Wren to look too');
    const jobId = await handOff(chat.runId, wren);
    const card = await raiseCard(jobId);

    expect(await viewOf(wren)).toMatchObject({ state: 'needs_you', needsYou: 1, running: 1 });
    expect(await viewOf(pip)).toMatchObject({ state: 'working', needsYou: 0, running: 1 });
    expect(await attentionKeys()).toEqual([`approval:${card}`]);
    expect((await viewOf(wren)).needsYouKeys).toEqual([`approval:${card}`]);
    expect((await viewOf(pip)).needsYouKeys).toEqual([]);
  });

  it('gives a card on the chat’s own turn to the Spark linked to the chat', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    await raiseCard(chat.runId);

    expect(await viewOf(pip)).toMatchObject({ state: 'needs_you', needsYou: 1, running: 1 });
    expect(await viewOf(wren)).toMatchObject({ state: 'idle', needsYou: 0 });
  });

  it('stops needing you once the card is set aside or dismissed, and still lists it', async () => {
    const chat = await runningChat('@Pip review parseDate');
    const jobId = await handOff(chat.runId, pip);
    const card = await raiseCard(jobId);
    expect((await viewOf(pip)).state).toBe('needs_you');

    await client.send('post', `/api/attention/approval:${card}/set-aside`).expect(204);

    expect(await viewOf(pip)).toMatchObject({ state: 'working', needsYou: 0, running: 1 });
    expect(await attentionKeys()).toEqual([`approval:${card}`]);

    const other = await runningChat('@Wren review parseDate');
    const otherCard = await raiseCard(await handOff(other.runId, wren));
    await client.send('post', `/api/attention/approval:${otherCard}/dismiss`).expect(204);
    expect(await viewOf(wren)).toMatchObject({ state: 'working', needsYou: 0 });
  });

  it('still needs you after the card was only read', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    const card = await raiseCard(chat.runId);

    await client.send('post', `/api/attention/approval:${card}/read`).expect(204);

    expect(await viewOf(pip)).toMatchObject({ state: 'needs_you', needsYou: 1 });
  });

  it('is Done for a finished turn until its item is read', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    await setStatus(chat.runId, 'succeeded');
    expect(await viewOf(pip)).toMatchObject({ state: 'done', running: 0 });

    await client.send('post', `/api/attention/run-done:${chat.runId}/read`).expect(204);

    expect((await viewOf(pip)).state).toBe('idle');
  });

  it('stays Done for an unread finished turn after a later job of its own succeeds', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    await setStatus(chat.runId, 'succeeded');
    await t.db.query(`UPDATE runs SET finished_at = now() - interval '5 minutes' WHERE id = $1`, [
      chat.runId,
    ]);
    const other = await runningChat('@Pip review parseDate');
    await setStatus(await handOff(other.runId, pip), 'succeeded');

    expect((await viewOf(pip)).state).toBe('done');
  });

  it('stays Done for an unread finished turn after a later job of its own was stopped', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    await setStatus(chat.runId, 'succeeded');
    await t.db.query(`UPDATE runs SET finished_at = now() - interval '5 minutes' WHERE id = $1`, [
      chat.runId,
    ]);
    const other = await runningChat('@Pip review parseDate');
    const job = await handOff(other.runId, pip);
    await t.db.query(`UPDATE runs SET status = 'cancelled', finished_at = now() WHERE id = $1`, [
      job,
    ]);

    expect(await viewOf(pip)).toMatchObject({ state: 'done', running: 0 });

    await client.send('post', `/api/attention/run-done:${chat.runId}/read`).expect(204);

    expect((await viewOf(pip)).state).toBe('idle');
  });

  it('stays Done for an unread finished turn after a quiet check in the same chat', async () => {
    const chat = await linkedChat(pip, 'Fix the crash');
    await setStatus(chat.runId, 'succeeded');
    await saveFlow(t, 'morning-check', [step('look', wren.id)]);
    await saveTriggers(t.db, t.workspaceId, 'morning-check', {
      ...workflowTriggersSchema.parse({}),
      quietWhenClean: true,
    });
    const started = await client
      .send('post', '/api/workflows/morning-check/runs', { conversationId: chat.conversationId })
      .expect(201);
    const check = (started.body as WorkflowRun).runId!;

    expect(await viewOf(pip)).toMatchObject({
      state: 'working',
      running: 1,
      workingIn: [{ runId: check, kind: 'chat' }],
    });

    await setStatus(check, 'succeeded');

    expect(await attentionKeys()).toEqual([`run-done:${chat.runId}`]);
    expect(await viewOf(pip)).toMatchObject({ state: 'done', running: 0 });

    await client.send('post', `/api/attention/run-done:${chat.runId}/read`).expect(204);

    expect((await viewOf(pip)).state).toBe('idle');
  });

  it('is not Done after the chat was opened or the item set aside', async () => {
    const opened = await linkedChat(pip, 'Fix the crash');
    await setStatus(opened.runId, 'succeeded');
    await client.send('post', `/api/conversations/${opened.conversationId}/seen`).expect(204);
    expect((await viewOf(pip)).state).toBe('idle');

    const aside = await linkedChat(wren, 'Write the notes');
    await setStatus(aside.runId, 'succeeded');
    await client.send('post', `/api/attention/run-done:${aside.runId}/set-aside`).expect(204);
    expect((await viewOf(wren)).state).toBe('idle');
  });
});
