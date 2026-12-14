import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Teammate } from '@spark-outpost/contracts';
import { createProject } from '../src/projects/projects.ts';
import { ASK_SPARK_REFUSALS } from '../src/spark-mcp/actions/ask-spark-limits.ts';
import { HANDOFF_REFUSALS } from '../src/spark-mcp/actions/ask-spark-handoff.ts';
import { publishReason } from '../src/workflow/publish-step-reason.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import {
  assistantRun as assistantRunIn,
  assistantScope,
  assistantSetup,
  setActs,
} from './ask-spark-support.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import {
  confirmCard,
  pendingCard,
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, eventually, startChat, type TestDb } from './support.ts';

const TOOL = 'spark_hand_to_spark';
const REQUEST = 'Check the README for the phrase zebra-crossing-42.';

let t: TestDb;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let assistant: string;
let askRun: string;
let juniper: Teammate;
let cleanWorkflows: () => Promise<void>;

beforeEach(async () => {
  cleanWorkflows = await useWorkflowsDir();
  t = await createTestDb();
  assistant = await assistantSetup(t);
  askRun = await assistantRunIn(t, assistant, 'Have Juniper look at the README');
  recorded = recordedHooks();
  juniper = await newSpark(t, 'Juniper');
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await t.cleanup();
  await cleanWorkflows();
});

async function open(runId = askRun) {
  await tools?.close();
  tools = await startSparkTools(t, assistantScope(assistant, runId, recorded));
  return tools;
}

async function jobs() {
  const { rows } = await t.db.query<{
    conversation_id: string;
    workflow_id: string;
    source: string;
    run_id: string;
    message: string;
  }>('SELECT conversation_id, workflow_id, source, run_id, message FROM workflow_runs');
  return rows;
}

async function camp() {
  return (await createProject(t.db, t.workspaceId, process.cwd())).project;
}

describe('Ask Spark hands a job to a Spark', () => {
  it('in Manual shows the handoff card and starts nothing until Do it', async () => {
    const project = await camp();
    const harness = await open();
    const result = await harness.call(TOOL, {
      spark: 'juniper',
      request: REQUEST,
      project: project.name,
    });
    expect(result.json()).toMatchObject({ outcome: 'waiting_for_user' });
    const pending = await pendingCard(t);
    expect(pending.options.map((option) => option.name)).toEqual(['Do it', 'Don’t']);
    expect(pending.title).toContain(`Hand a job to Juniper in a new chat in ${project.name}`);
    expect(pending.payload.sparkAction).toMatchObject({
      action: 'ask_spark',
      op: 'hand_to_spark',
      text: REQUEST,
      projectId: project.id,
      conversationId: null,
      handoff: { sparkId: juniper.id, sparkName: 'Juniper', place: { kind: 'camp' } },
    });
    expect(await jobs()).toEqual([]);

    const done = await confirmCard(t);
    const [job] = await jobs();
    const link = `spark-outpost://chat/${job!.conversation_id}`;
    expect(done.payload.sparkResult).toMatchObject({
      state: 'done',
      message: `Handed a read-only job to Juniper in a new chat in ${project.name}. Its reply stays in the run and goes to no chat’s agent: open the run under Sparks → Runs, or at ${link}`,
      output: { conversationId: job!.conversation_id, link },
    });
    expect(job).toMatchObject({ workflow_id: 'spark-job', source: 'assistant', message: REQUEST });
    expect(job!.conversation_id).not.toBe(assistant);
    const chat = await t.db.query<{ run_chat: boolean; projects: number }>(
      `SELECT c.run_chat, (SELECT count(*)::int FROM conversation_projects p
         WHERE p.conversation_id = c.id AND p.project_id = $2) AS projects
       FROM conversations c WHERE c.id = $1`,
      [job!.conversation_id, project.id],
    );
    expect(chat.rows[0]).toEqual({ run_chat: true, projects: 1 });
  });

  it('records the job as a workflow turn that is never the user’s message', async () => {
    await setActs(t, 'act');
    const project = await camp();
    const harness = await open();
    const result = await harness.call(TOOL, {
      spark: 'Juniper',
      request: 'Push the branch and open a pull request',
      project: project.name,
    });
    expect(result.json()).toMatchObject({ outcome: 'done' });
    const [job] = await jobs();
    const { rows } = await t.db.query<{ source: string; content: string }>(
      `SELECT r.source, m.content FROM runs r JOIN messages m ON m.id = r.user_message_id
       WHERE r.id = $1`,
      [job!.run_id],
    );
    expect(rows[0]).toEqual({
      source: 'workflow',
      content: '@spark-job Push the branch and open a pull request',
    });
    const input = await loadRunInput(t.db, job!.run_id);
    expect(publishReason({ ...input, mode: 'do', level: 'full-auto' })).toBeNull();
    const threads = await t.db.query('SELECT 1 FROM threads');
    expect(threads.rowCount).toBe(0);
  });

  it('in Act runs at once in a chat the question names, and asks when it does not name it', async () => {
    await setActs(t, 'act');
    const { conversationId } = await startChat(t, 'Billing export');
    const named = await assistantRunIn(
      t,
      assistant,
      'Have Juniper check the README in Billing export',
    );
    const harness = await open(named);
    const result = await harness.call(TOOL, {
      spark: 'Juniper',
      request: REQUEST,
      chat: conversationId,
    });
    expect(result.json()).toMatchObject({
      outcome: 'done',
      message: `Handed a read-only job to Juniper in “Billing export”. Its reply stays in the run and goes to no chat’s agent: open the run under Sparks → Runs, or at spark-outpost://chat/${conversationId}`,
    });
    expect(await jobs()).toMatchObject([
      { conversation_id: conversationId, source: 'assistant', workflow_id: 'spark-job' },
    ]);

    const unnamed = await open(askRun);
    const asked = await unnamed.call(TOOL, {
      spark: 'Juniper',
      request: REQUEST,
      chat: conversationId,
    });
    expect(asked.json()).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await jobs()).toHaveLength(1);
  });

  it('refuses a Spark that does not exist or a name two Sparks share', async () => {
    await setActs(t, 'act');
    const project = await camp();
    await newSpark(t, 'Code Review');
    await newSpark(t, 'Code  Review');
    const harness = await open();
    const missing = await harness.call(TOOL, {
      spark: 'Nobody',
      request: REQUEST,
      project: project.name,
    });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('No Spark called Nobody. Sparks: ');
    const shared = await harness.call(TOOL, {
      spark: 'code review',
      request: REQUEST,
      project: project.name,
    });
    expect(shared.isError).toBe(true);
    expect(shared.text).toContain('More than one Spark is called code review.');
    expect(await jobs()).toEqual([]);
    const cards = await t.db.query(`SELECT 1 FROM approvals WHERE kind = 'spark_action'`);
    expect(cards.rowCount).toBe(0);
  });

  it('needs exactly one place and never runs in its own conversation', async () => {
    await setActs(t, 'act');
    const project = await camp();
    const harness = await open();
    const nowhere = await harness.call(TOOL, { spark: 'Juniper', request: REQUEST });
    expect(nowhere.text).toContain(HANDOFF_REFUSALS.place);
    const both = await harness.call(TOOL, {
      spark: 'Juniper',
      request: REQUEST,
      project: project.name,
      chat: assistant,
    });
    expect(both.text).toContain(HANDOFF_REFUSALS.place);
    const own = await harness.call(TOOL, { spark: 'Juniper', request: REQUEST, chat: assistant });
    expect(own.text).toContain(ASK_SPARK_REFUSALS.assistantChat);
    expect(await jobs()).toEqual([]);
  });

  it('shows a card even in Act for a question that mentioned browser tabs', async () => {
    await setActs(t, 'act');
    const project = await camp();
    const tabs = await assistantRunIn(t, assistant, 'Have Juniper check this page', 'pages');
    const harness = await open(tabs);
    const result = await harness.call(TOOL, {
      spark: 'Juniper',
      request: REQUEST,
      project: project.name,
    });
    expect(result.json()).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await jobs()).toEqual([]);
  });

  it('follows When Ask Spark acts for a spoken question like a typed one', async () => {
    const project = await camp();
    const spoken = await assistantRunIn(t, assistant, 'Have Juniper check the README', 'voice');
    const manual = await open(spoken);
    const args = { spark: 'Juniper', request: REQUEST, project: project.name };
    expect((await manual.call(TOOL, args)).json()).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await jobs()).toEqual([]);
    await setActs(t, 'act');
    const acting = await open(spoken);
    expect((await acting.call(TOOL, args)).json()).toMatchObject({ outcome: 'done' });
    expect(await jobs()).toHaveLength(1);
  });

  it('from a paired device follows the rules for starting a chat there', async () => {
    const project = await camp();
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [askRun, randomUUID()]);
    const manual = await open();
    const args = { spark: 'Juniper', request: REQUEST, project: project.name };
    const asked = await manual.call(TOOL, args);
    expect(asked.json()).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await jobs()).toEqual([]);
    await setActs(t, 'act');
    const acting = await open();
    const started = await acting.call('spark_start_chat', { project: project.name, task: 'Hi' });
    const handed = await acting.call(TOOL, args);
    expect(handed.isError).toBe(started.isError);
    expect(handed.json()).toMatchObject({ outcome: 'done' });
  });

  it('audits the handoff naming Ask Spark and the Spark, never the request', async () => {
    const project = await camp();
    const harness = await open();
    await harness.call(TOOL, { spark: 'Juniper', request: REQUEST, project: project.name });
    await confirmCard(t);
    const live = recorded.audited.map((entry) => JSON.stringify(entry));
    const asked = live.filter((line) => line.includes('spark/ask_spark'));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((line) => line.includes('Ask Spark') && line.includes('Juniper'))).toBe(
      true,
    );
    const persisted = await eventually(async () => {
      const { rows } = await t.db.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM run_protocol_log WHERE run_id = $1 AND method = 'spark/ask_spark'`,
        [askRun],
      );
      return rows.length > 0 ? rows.map((row) => row.payload) : null;
    });
    expect(persisted).toEqual([
      {
        action: {
          action: 'ask_spark',
          op: 'hand_to_spark',
          sparkId: juniper.id,
          spark: 'Juniper',
          conversationId: null,
          projectId: project.id,
          place: 'camp',
        },
        by: 'Ask Spark',
        outcome: 'done',
        url: null,
      },
    ]);
    const stored = [...live, ...persisted.map((payload) => JSON.stringify(payload))];
    expect(stored.some((line) => line.includes('zebra-crossing-42'))).toBe(false);
    expect(stored.some((line) => line.includes('hand_to_spark'))).toBe(true);
  });
});
