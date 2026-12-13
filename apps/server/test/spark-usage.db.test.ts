import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SPARK_JOB_WORKFLOW_ID,
  type SparkUsage,
  type Teammate,
  type WorkflowRunSource,
  type WorkflowUsage,
} from '@spark-outpost/contracts';
import { insertWorkflowRun } from '../src/crew-flows/run-records.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { ROUTE_RULES } from '../src/remote/route-rules.ts';
import { deliverAsk } from '../src/threads/deliver-ask.ts';
import { createTestApp, localClient } from './app-support.ts';
import { fakeTarget, messageAsk, turnsOf } from './chat-ask-fixtures.ts';
import { newSpark, saveFlow, step, useWorkflowsDir } from './crew-workflow-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';
import { emptyChat } from './thread-fixtures.ts';

let t: TestDb;
let client: ReturnType<typeof localClient>;
let dropWorkflows: () => Promise<void>;
let pip: Teammate;
let wren: Teammate;

beforeEach(async () => {
  t = await createTestDb();
  dropWorkflows = await useWorkflowsDir();
  client = localClient(createTestApp(t));
  await connectCliProvider(t, 'claude');
  pip = await newSpark(t, 'Pip');
  wren = await newSpark(t, 'Wren', { instructions: 'Hand risky changes to Pip first.' });
});

afterEach(async () => {
  await t.cleanup();
  await dropWorkflows();
});

async function spend(runId: string, tokens: number, costUsd: number | null) {
  await t.db.query(
    `UPDATE runs SET status = 'succeeded', input_tokens = $2, output_tokens = 0, cost_usd = $3
     WHERE id = $1`,
    [runId, tokens, costUsd],
  );
}

async function linkedChat(tokens: number, costUsd: number | null): Promise<string> {
  const conversationId = randomUUID();
  await client.send('put', `/api/conversations/${conversationId}/teammate`, {
    teammateId: pip.id,
  });
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content: 'Review my branch' },
    { provider: 'claude' },
  );
  await spend(sent.run.id, tokens, costUsd);
  return conversationId;
}

async function childRun(
  parentRunId: string,
  spark: Record<string, unknown>,
  tokens: number,
  costUsd: number | null,
): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, parent_run_id,
       role, route, input_tokens, output_tokens, cost_usd)
     SELECT $1, conversation_id, user_message_id, provider, 'succeeded', id, 'spark', $3,
       $4, 0, $5
     FROM runs WHERE id = $2`,
    [id, parentRunId, JSON.stringify({ name: 'Pip', spark }), tokens, costUsd],
  );
  return id;
}

async function usageOf(sparkId: string): Promise<SparkUsage> {
  const response = await client.get(`/api/teammates/${sparkId}/usage`);
  expect(response.status).toBe(200);
  return response.body as SparkUsage;
}

const RISK_REVIEW = { id: 'risk-review', name: 'Risk review', stepId: 'look' };
const ONE_JOB = { id: SPARK_JOB_WORKFLOW_ID, name: 'Pip', stepId: SPARK_JOB_WORKFLOW_ID };

async function flowRun(
  source: WorkflowRunSource,
  tokens: number,
  costUsd: number | null,
  flow = RISK_REVIEW,
) {
  const chat = await startChat(t, `Run ${source}`);
  await spend(chat.runId, tokens, costUsd);
  await insertWorkflowRun(t.db, {
    id: randomUUID(),
    workspaceId: t.workspaceId,
    workflow: { id: flow.id, name: flow.name, steps: [step(flow.stepId, pip.id)] },
    kind: 'run',
    source,
    conversationId: chat.conversationId,
    runId: chat.runId,
    message: 'Look at this',
    continues: false,
  });
  return chat;
}

async function stepRun(source: WorkflowRunSource, tokens: number, flow = RISK_REVIEW) {
  const chat = await flowRun(source, 1, null, flow);
  const id = await childRun(
    chat.runId,
    { id: pip.id, role: '', only: true, step: flow.stepId },
    tokens,
    null,
  );
  await t.db.query(
    `UPDATE workflow_run_steps s SET run_id = $2 FROM workflow_runs w
     WHERE w.id = s.workflow_run_id AND w.run_id = $1`,
    [chat.runId, id],
  );
  return id;
}

async function typedTurn(content: string, source?: 'ui'): Promise<string> {
  const sent = await client.send('post', `/api/conversations/${randomUUID()}/messages`, {
    id: randomUUID(),
    content,
    ...(source ? { source } : {}),
  });
  expect(sent.status).toBe(201);
  return (sent.body as { run: { id: string } }).run.id;
}

async function turnFromAnotherChat(): Promise<string> {
  const sender = { id: await emptyChat(t, 'Orders API'), title: 'Orders API' };
  const receiver = await emptyChat(t, 'Billing export');
  const ask = await messageAsk(t, sender, receiver, 'Have Pip review the export.');
  expect(await deliverAsk(t.db, ask, fakeTarget)).toBe('started');
  const [turn] = await turnsOf(t, receiver);
  expect(turn?.source).toBe('chat');
  return turn!.id;
}

describe('where a Spark is used', () => {
  it('lists the workflows whose steps name it and the Sparks whose instructions do', async () => {
    await saveFlow(t, 'risk-review', [
      step('scan', wren.id),
      step('judge', pip.id, { dependsOn: ['scan'] }),
    ]);
    await saveFlow(t, 'notes', [step('write', wren.id)]);

    const usage = await usageOf(pip.id);

    expect(usage.workflows).toEqual([
      { id: 'risk-review', name: 'Flow risk-review', steps: [2], stepCount: 2 },
    ]);
    expect(usage.sparks).toEqual([{ id: wren.id, name: 'Wren' }]);
    expect((await usageOf(wren.id)).sparks).toEqual([]);
  });

  it('counts linked chats with their spend, archived ones included', async () => {
    await linkedChat(100, 0.5);
    const archived = await linkedChat(50, 0.25);
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [archived]);
    await client.send('put', `/api/conversations/${randomUUID()}/teammate`, {
      teammateId: pip.id,
    });

    const { chats, recent } = await usageOf(pip.id);

    expect(chats).toMatchObject({ count: 2, tokens: 150, costUsd: 0.75 });
    expect(chats.lastAt).not.toBeNull();
    expect(recent.map((entry) => entry.kind)).toEqual(['chat', 'chat']);
  });

  it('counts @Spark jobs and workflow steps apart and leaves test runs out', async () => {
    const chat = await startChat(t, '@Pip look at this');
    await childRun(chat.runId, { id: pip.id, role: 'Code reviewer', only: true }, 40, 0.1);
    await childRun(chat.runId, { id: pip.id, role: 'Code reviewer', only: true }, 60, null);
    await childRun(chat.runId, { id: pip.id, role: '', only: true, step: 'judge' }, 7, 0.02);
    await childRun(
      chat.runId,
      { id: pip.id, role: '', only: true, step: 'judge', test: true },
      9,
      1,
    );
    await childRun(chat.runId, { id: wren.id, role: '', only: true }, 500, 5);

    const usage = await usageOf(pip.id);

    expect(usage.jobs).toMatchObject({ count: 2, tokens: 100, costUsd: 0.1 });
    expect(usage.steps).toMatchObject({ count: 1, tokens: 7, costUsd: 0.02 });
    expect(usage.chats).toEqual({ count: 0, lastAt: null, tokens: 0, costUsd: null });
    expect(usage.recent.map((entry) => entry.kind).sort()).toEqual(['job', 'job', 'step']);
    expect(usage.recent[0]).toMatchObject({
      conversationId: chat.conversationId,
      status: 'succeeded',
    });
  });

  it('counts one job handed over by a chat’s agent as a job, not a workflow step', async () => {
    const handedOver = await stepRun('agent', 30, ONE_JOB);
    const workflowStep = await stepRun('manual', 7);

    const usage = await usageOf(pip.id);
    const recent = new Map(usage.recent.map((entry) => [entry.id, entry]));

    expect(usage.jobs).toMatchObject({ count: 1, tokens: 30 });
    expect(usage.steps).toMatchObject({ count: 1, tokens: 7 });
    expect(recent.get(handedOver)).toMatchObject({
      kind: 'job',
      workflowName: null,
      requestedBy: 'agent',
    });
    expect(recent.get(workflowStep)).toMatchObject({
      kind: 'step',
      workflowName: 'Risk review',
      requestedBy: 'user',
    });
  });

  it('says who asked for each job and which agent and model ran it', async () => {
    const job = { id: pip.id, role: '', only: true };
    const typedJob = await childRun(await typedTurn('@Pip look at this'), job, 1, null);
    const typedInAppJob = await childRun(await typedTurn('@Pip look again', 'ui'), job, 1, null);
    const askedJob = await childRun(await turnFromAnotherChat(), job, 1, null);
    const bot = await startChat(t, 'Have Pip look');
    await t.db.query(`UPDATE runs SET source = 'assistant' WHERE id = $1`, [bot.runId]);
    const botJob = await childRun(bot.runId, job, 1, null);
    const lane = await startChat(t, 'Workflow report');
    await t.db.query(`UPDATE runs SET source = 'workflow' WHERE id = $1`, [lane.runId]);
    const laneJob = await childRun(lane.runId, job, 1, null);
    const scheduled = await stepRun('schedule', 1);
    const triggered = await stepRun('trigger', 1);
    const fromAgent = await stepRun('agent', 1);
    await t.db.query(`UPDATE runs SET provider = 'codex', model = 'gpt-5.2' WHERE id = $1`, [
      scheduled,
    ]);
    const linked = await linkedChat(1, null);

    const recent = new Map((await usageOf(pip.id)).recent.map((entry) => [entry.id, entry]));

    expect(recent.get(typedJob)).toMatchObject({ requestedBy: 'user', model: null });
    expect(recent.get(typedInAppJob)?.requestedBy).toBe('user');
    expect(recent.get(askedJob)?.requestedBy).toBe('agent');
    expect(recent.get(botJob)?.requestedBy).toBe('assistant');
    expect(recent.get(laneJob)?.requestedBy).toBe('workflow');
    expect(recent.get(scheduled)).toMatchObject({
      requestedBy: 'schedule',
      provider: 'codex',
      model: 'gpt-5.2',
      workflowName: 'Risk review',
    });
    expect(recent.get(triggered)?.requestedBy).toBe('trigger');
    expect(recent.get(fromAgent)?.requestedBy).toBe('agent');
    expect(recent.get(linked)).toMatchObject({ requestedBy: 'user', provider: 'claude' });
  });

  it('answers 404 for a deleted Spark', async () => {
    await client.send('delete', `/api/teammates/${pip.id}`);
    expect((await client.get(`/api/teammates/${pip.id}/usage`)).status).toBe(404);
  });
});

describe('where a workflow ran', () => {
  it('groups runs by how they started and names the chats they ran in', async () => {
    const manual = await flowRun('manual', 100, 0.5);
    await childRun(manual.runId, { id: pip.id, role: '', only: true, step: 'look' }, 20, 0.1);
    await flowRun('trigger', 10, null);
    await flowRun('trigger', 30, 0.2);

    const response = await client.get('/api/workflows/risk-review/usage');
    const usage = response.body as WorkflowUsage;

    expect(response.status).toBe(200);
    expect(usage.total).toMatchObject({ count: 3, tokens: 160 });
    expect(usage.total.costUsd).toBeCloseTo(0.8);
    expect(usage.sources.map(({ source, count, tokens }) => [source, count, tokens])).toEqual([
      ['trigger', 2, 40],
      ['manual', 1, 120],
    ]);
    expect(usage.chats).toHaveLength(3);
    expect(usage.chats.map((chat) => chat.runs)).toEqual([1, 1, 1]);
    expect(usage.chats.map((chat) => chat.conversationId)).toContain(manual.conversationId);
  });

  it('is empty for a workflow that never ran', async () => {
    const usage = (await client.get('/api/workflows/never-ran/usage')).body as WorkflowUsage;
    expect(usage).toEqual({
      total: { count: 0, lastAt: null, tokens: 0, costUsd: null },
      sources: [],
      chats: [],
    });
  });
});

describe('usage routes on a paired device', () => {
  it('are readable, and the Spark for new chats changes behind Change settings', () => {
    const rule = (line: string) => ROUTE_RULES.get(line);
    expect(rule('GET /api/teammates/:id/usage')).toBe('always');
    expect(rule('GET /api/workflows/:id/usage')).toBe('always');
    expect(rule('PUT /api/teammate-default')).toBe('settings');
    expect(rule('POST /api/conversations/:id/default-teammate')).toBe('always');
  });
});
