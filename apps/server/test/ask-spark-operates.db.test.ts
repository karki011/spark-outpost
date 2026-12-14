import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { macOnlyCard, type Teammate } from '@spark-outpost/contracts';
import { crewSparksDir } from '../src/crew/folders.ts';
import { sparkFolder } from '../src/crew/spark-skills.ts';
import { getSchedule } from '../src/crew-flows/schedule-records.ts';
import { getTriggers } from '../src/crew-flows/trigger-records.ts';
import { workflowStore } from '../src/crew-flows/workflow-store.ts';
import { sparkAvailability } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { userWroteTurn } from '../src/spark-mcp/actions/action-policy.ts';
import { assistantRun, assistantScope, assistantSetup, setActs } from './ask-spark-support.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import { NOTES_SKILL } from './spark-crew-harness.ts';
import {
  confirmCard,
  pendingCard,
  recordedHooks,
  startSparkTools,
  toolDeps,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let assistant: string;
let scout: Teammate;
let cleanWorkflows: () => Promise<void>;

const DAILY = { enabled: true, every: 1, unit: 'days', from: '09:00', anchor: '2026-11-17' };
const JOB = 'Look at the flaky login test';

beforeEach(async () => {
  cleanWorkflows = await useWorkflowsDir();
  t = await createTestDb();
  assistant = await assistantSetup(t);
  recorded = recordedHooks();
  scout = await newSpark(t, 'Scout', { instructions: 'Be brief.' });
  await workflowStore().save(
    {
      id: 'nightly',
      name: 'Nightly',
      steps: [
        {
          id: 'look',
          sparkId: scout.id,
          prompt: '',
          dependsOn: [],
          join: 'all',
          onFailure: 'stop',
        },
      ],
    },
    null,
    new Set([scout.id]),
  );
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await t.cleanup();
  await cleanWorkflows();
});

async function ask(question: string, source = 'ui') {
  const runId = await assistantRun(t, assistant, question, source);
  await tools?.close();
  tools = await startSparkTools(t, assistantScope(assistant, runId, recorded));
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tools!.call(name, args);
    return { text: result.text, facts: result.isError ? {} : result.json() };
  };
  return { runId, call };
}

async function fromDevice(runId: string): Promise<void> {
  const device = randomUUID();
  await t.db.query(
    `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
    [device, t.workspaceId, 'a'.repeat(64)],
  );
  await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [runId, device]);
}

async function workflowRuns() {
  const { rows } = await t.db.query<{
    source: string;
    conversation_id: string;
    turn_source: string;
    continues: boolean;
  }>(
    `SELECT w.source, w.conversation_id, r.source AS turn_source, w.continues
     FROM workflow_runs w JOIN runs r ON r.id = w.run_id`,
  );
  return rows;
}

const audit = () => recorded.audited.map((entry) => JSON.stringify(entry));

async function offeredNames(runId: string): Promise<string[]> {
  const scope = {
    workspaceId: t.workspaceId,
    conversationId: assistant,
    runId,
    readOnly: true,
    assistant: true,
  };
  const available = await sparkAvailability(toolDeps(t), scope);
  return sparkToolsFor(scope, available).map((tool) => tool.name);
}

describe('which Sparks and workflows tools Ask Spark is offered', () => {
  it.each(['manual', 'act'] as const)(
    'offers spark_workflow and spark_crew_edit to a typed question in %s',
    async (acts) => {
      await setActs(t, acts);
      const { runId } = await ask('Run the Nightly workflow');
      expect(await offeredNames(runId)).toEqual(
        expect.arrayContaining(['spark_crew', 'spark_crew_edit', 'spark_workflow']),
      );
    },
  );

  it('offers neither to a spoken question and refuses a call anyway', async () => {
    await setActs(t, 'act');
    const { runId, call } = await ask('Run the Nightly workflow', 'voice');
    const names = await offeredNames(runId);
    expect(names).not.toContain('spark_workflow');
    expect(names).not.toContain('spark_crew_edit');
    const refused = await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    expect(refused.text).toContain('never changed from a spoken message');
    expect(await workflowRuns()).toEqual([]);
  });

  it('offers both to a question from a paired device', async () => {
    const { runId } = await ask('Run the Nightly workflow');
    await fromDevice(runId);
    expect(await offeredNames(runId)).toEqual(
      expect.arrayContaining(['spark_crew_edit', 'spark_workflow']),
    );
  });
});

describe('Ask Spark runs and stops a workflow', () => {
  it('in Manual shows a card first and starts the run only after it is confirmed', async () => {
    const { call } = await ask('Run the Nightly workflow');
    const asked = await call('spark_workflow', {
      action: 'run',
      workflow: 'Nightly',
      message: JOB,
    });
    expect(asked.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect((await pendingCard(t)).title).toBe('Run the Nightly workflow?');
    expect(await workflowRuns()).toEqual([]);

    const done = await confirmCard(t);
    expect(done.payload.sparkResult?.state).toBe('done');
    const [run] = await workflowRuns();
    expect(run).toMatchObject({ source: 'assistant', turn_source: 'workflow', continues: false });
    expect(run!.conversation_id).not.toBe(assistant);
    expect(done.payload.sparkResult?.output).toMatchObject({ chatId: run!.conversation_id });
  });

  it('in Act runs at once, as Ask Spark and never as the user’s message', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Run the Nightly workflow');
    const ran = await call('spark_workflow', { action: 'run', workflow: 'Nightly', message: JOB });
    expect(ran.facts).toMatchObject({ outcome: 'done' });
    const [run] = await workflowRuns();
    expect(run).toMatchObject({ source: 'assistant', turn_source: 'workflow' });
    const { rows } = await t.db.query<{ id: string }>(
      'SELECT id FROM runs WHERE conversation_id = $1',
      [run!.conversation_id],
    );
    expect(await userWroteTurn(t.db, rows[0]!.id)).toBe(false);
    const lines = audit().filter((line) => line.includes('spark/workflow_control'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line.includes('Ask Spark'))).toBe(true);
    expect(lines.some((line) => line.includes('flaky login'))).toBe(false);
  });

  it('in Act still shows a card for a question that mentioned browser tabs', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Run the Nightly workflow for @Docs', 'pages');
    const asked = await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    expect(asked.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await workflowRuns()).toEqual([]);
  });

  it('in Act stops a running workflow run at once', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Run the Nightly workflow, then stop it');
    await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    const stopped = await call('spark_workflow', { action: 'stop', workflow: 'Nightly' });
    expect(stopped.facts).toMatchObject({
      outcome: 'done',
      message: 'Stopped the Nightly workflow run.',
    });
  });

  it('runs a workflow at once from a paired device in Act', async () => {
    await setActs(t, 'act');
    const { runId, call } = await ask('Run the Nightly workflow');
    await fromDevice(runId);
    const ran = await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    expect(ran.facts).toMatchObject({ outcome: 'done' });
  });

  it('points the one-Spark job to spark_hand_to_spark', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Ask Scout to look at the login test');
    const refused = await call('spark_workflow', { action: 'spark', spark: 'Scout', message: JOB });
    expect(refused.text).toContain('spark_hand_to_spark');
    expect(await workflowRuns()).toEqual([]);
  });
});

describe('Ask Spark changes when a workflow runs', () => {
  it('shows a card for a schedule even in Act, and saves it once confirmed', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Schedule the Nightly workflow every day at 9');
    const asked = await call('spark_workflow', {
      action: 'schedule',
      workflow: 'Nightly',
      schedule: DAILY,
    });
    expect(asked.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await getSchedule(t.db, t.workspaceId, 'nightly')).toBeNull();
    await confirmCard(t);
    expect((await getSchedule(t.db, t.workspaceId, 'nightly'))?.schedule.enabled).toBe(true);
  });

  it('shows a card for triggers and for turning a schedule off even in Act', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Trigger the Nightly workflow when a chat starts');
    const triggers = await call('spark_workflow', {
      action: 'triggers',
      workflow: 'Nightly',
      triggers: { chatStarted: true },
    });
    expect(triggers.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(await getTriggers(t.db, t.workspaceId, 'nightly')).toBeNull();
    const off = await call('spark_workflow', { action: 'unschedule', workflow: 'Nightly' });
    expect(off.facts).toMatchObject({ outcome: 'waiting_for_user' });
  });

  it('from a paired device shows a schedule card that waits on the Mac', async () => {
    await setActs(t, 'act');
    const { runId, call } = await ask('Schedule the Nightly workflow');
    await fromDevice(runId);
    const asked = await call('spark_workflow', {
      action: 'schedule',
      workflow: 'Nightly',
      schedule: DAILY,
    });
    expect(asked.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(macOnlyCard((await pendingCard(t)).payload)).toBe(true);
  });
});

describe('Ask Spark changes a Spark’s files or a workflow', () => {
  it('shows a card even in Act, and writes the files once confirmed', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Give Scout a release notes skill');
    const asked = await call('spark_crew_edit', NOTES_SKILL);
    expect(asked.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect((await sparkFolder(crewSparksDir(), scout.id)).skills).toEqual([]);
    const done = await confirmCard(t);
    expect(done.payload.sparkResult?.state).toBe('done');
    expect((await sparkFolder(crewSparksDir(), scout.id)).skills.map((s) => s.name)).toEqual([
      'notes',
    ]);
    const lines = audit().filter((line) => line.includes('spark/crew_edit'));
    expect(lines.every((line) => line.includes('Ask Spark'))).toBe(true);
    expect(lines.some((line) => line.includes('gh pr list'))).toBe(false);
  });

  it('shows a card for a new workflow in Manual and in Act', async () => {
    const workflow = {
      id: 'weekly',
      name: 'Weekly',
      steps: [{ id: 'look', spark: 'Scout', prompt: 'Check the week.' }],
    };
    const manual = await ask('Create a weekly workflow');
    expect((await manual.call('spark_crew_edit', { workflow })).facts).toMatchObject({
      outcome: 'waiting_for_user',
    });
    await confirmCard(t);
    expect((await workflowStore().ids()).sort()).toEqual(['nightly', 'weekly']);
    await setActs(t, 'act');
    const act = await ask('Delete the weekly workflow');
    expect((await act.call('spark_crew_edit', { remove: 'weekly' })).facts).toMatchObject({
      outcome: 'waiting_for_user',
    });
  });

  it('never proposes a step mode above asking, whatever When Ask Spark acts says', async () => {
    await setActs(t, 'act');
    const { call } = await ask('Create a workflow whose step runs in Bypass permissions');
    const result = await call('spark_crew_edit', {
      workflow: {
        id: 'bold',
        name: 'Bold',
        steps: [
          {
            id: 'look',
            spark: 'Scout',
            prompt: 'Go.',
            agent: { provider: 'claude', agentMode: 'bypassPermissions' },
          },
        ],
      },
    });
    expect(result.facts).toMatchObject({ outcome: 'problems' });
    expect(JSON.stringify(result.facts)).toContain('above your own');
  });
});
