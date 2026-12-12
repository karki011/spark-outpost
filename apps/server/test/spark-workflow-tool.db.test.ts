import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  workflowTriggersSchema,
  type Teammate,
  type WorkflowControlAction,
} from '@spark-outpost/contracts';
import { getSchedule } from '../src/crew-flows/schedule-records.ts';
import { getTriggers, saveTriggers } from '../src/crew-flows/trigger-records.ts';
import { controlWorkflow } from '../src/crew-flows/workflow-control.ts';
import { workflowStore } from '../src/crew-flows/workflow-store.ts';
import { newId } from '../src/persistence/ids.ts';
import { saveRemoteSwitches } from '../src/remote/store.ts';
import { recordObservation } from '../src/persistence/observations.ts';
import { useCrewTools } from './spark-crew-harness.ts';
import { confirmCard, pendingCard } from './spark-mcp-support.ts';
import { connectCliProvider, type TestDb } from './support.ts';

const crew = useCrewTools();
const { call } = crew;
let t: TestDb;
let chat: { conversationId: string; runId: string };
let scout: Teammate;

beforeEach(async () => {
  ({ t, chat, scout } = crew.state());
  await connectCliProvider(t, 'claude');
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

const agentRuns = async () => {
  const { rows } = await t.db.query<{ conversation_id: string }>(
    `SELECT conversation_id FROM workflow_runs WHERE source = 'agent'`,
  );
  return rows;
};

const DAILY = { enabled: true, every: 1, unit: 'days', from: '09:00', anchor: '2026-11-17' };

describe('spark_workflow', () => {
  it('runs a workflow at once in Bypass permissions, in a new chat', async () => {
    await crew.setRun('bypassPermissions');
    const result = await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    expect(result.facts).toMatchObject({
      outcome: 'done',
      message: 'Started the Nightly workflow in a new chat.',
    });
    const runs = await agentRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.conversation_id).not.toBe(chat.conversationId);
  });

  it('keeps the models the lead assigned with the run', async () => {
    await crew.setRun('bypassPermissions');
    const result = await call('spark_workflow', {
      action: 'run',
      workflow: 'Nightly',
      assign: [{ spark: scout.name, model: 'sonnet', effort: 'low' }],
    });
    expect(result.facts).toMatchObject({ outcome: 'done' });
    const { rows } = await t.db.query<{ assignments: unknown }>(
      `SELECT assignments FROM workflow_runs WHERE source = 'agent'`,
    );
    expect(rows[0]?.assignments).toEqual([
      { sparkId: scout.id, name: scout.name, model: 'sonnet', effort: 'low' },
    ]);
  });

  it('refuses an assignment for a Spark outside the workflow or with no model', async () => {
    await crew.setRun('bypassPermissions');
    const stranger = await call('spark_workflow', {
      action: 'run',
      workflow: 'Nightly',
      assign: [{ spark: 'Nobody', tier: 'light' }],
    });
    expect(stranger.text).toContain(`Nobody is not a Spark in this job. Sparks: ${scout.name}.`);
    const empty = await call('spark_workflow', {
      action: 'run',
      workflow: 'Nightly',
      assign: [{ spark: scout.name, effort: 'low' }],
    });
    expect(empty.text).toContain(`${scout.name}: give an agent, a tier or a model.`);
    await t.db.query(
      `INSERT INTO provider_capabilities (workspace_id, provider, models, efforts, default_model)
       VALUES ($1, 'claude', $2, '[]', 'sonnet')
       ON CONFLICT (workspace_id, provider) DO UPDATE SET models = EXCLUDED.models`,
      [t.workspaceId, JSON.stringify([{ id: 'sonnet', label: 'Sonnet 5.5', description: null }])],
    );
    const unknown = await call('spark_workflow', {
      action: 'run',
      workflow: 'Nightly',
      assign: [{ spark: scout.name, model: 'gpt-9' }],
    });
    expect(unknown.text).toContain(`${scout.name} runs on claude.`);
    expect(unknown.text).toContain('Models: sonnet');
    expect(await agentRuns()).toHaveLength(0);
  });

  it('hands one job to a Spark beside this chat, on the tier the lead picked', async () => {
    await crew.setRun('bypassPermissions');
    const result = await call('spark_workflow', {
      action: 'spark',
      spark: scout.name,
      message: 'Check the README for typos.',
      assign: [{ spark: scout.name, model: 'sonnet' }],
    });
    expect(result.facts).toMatchObject({ outcome: 'done' });
    const { rows } = await t.db.query<{
      conversation_id: string;
      assignments: unknown;
      workflow_id: string;
    }>(
      `SELECT conversation_id, assignments, workflow_id FROM workflow_runs WHERE source = 'agent'`,
    );
    expect(rows).toEqual([
      {
        conversation_id: chat.conversationId,
        workflow_id: 'spark-job',
        assignments: [{ sparkId: scout.id, name: scout.name, model: 'sonnet' }],
      },
    ]);
  });

  it('asks in Manual before handing a job to a Spark', async () => {
    const result = await call('spark_workflow', {
      action: 'spark',
      spark: scout.name,
      message: 'Check the README.',
    });
    expect(result.text).toContain('waiting_for_user');
    expect((await pendingCard(t)).title).toBe(`Hand this job to ${scout.name}?`);
    await confirmCard(t);
    expect(await agentRuns()).toHaveLength(1);
  });

  it('refuses a Spark job with no job or an unknown Spark', async () => {
    await crew.setRun('bypassPermissions');
    const empty = await call('spark_workflow', { action: 'spark', spark: scout.name });
    expect(empty.text).toContain('spark needs spark (a Spark name) and message (the job).');
    const nobody = await call('spark_workflow', { action: 'spark', spark: 'Nobody', message: 'x' });
    expect(nobody.text).toContain('No Spark called Nobody.');
    expect(await agentRuns()).toHaveLength(0);
  });

  it('starts one run for the same card done twice', async () => {
    const action: WorkflowControlAction = {
      action: 'workflow_control',
      op: 'run',
      workflowId: 'nightly',
      name: 'Nightly',
      message: '',
      project: null,
      messageId: newId(),
    };
    await controlWorkflow({ db: t.db, workspaceId: t.workspaceId }, action);
    await controlWorkflow({ db: t.db, workspaceId: t.workspaceId }, action);
    expect(await agentRuns()).toHaveLength(1);
  });

  it('says an ended run had ended, refuses another workflow’s run and a card with no run', async () => {
    const deps = { db: t.db, workspaceId: t.workspaceId };
    const started = await controlWorkflow(deps, {
      action: 'workflow_control',
      op: 'run',
      workflowId: 'nightly',
      name: 'Nightly',
      message: '',
      project: null,
      messageId: newId(),
    });
    const workflowRunId = started.output.workflowRunId as string;
    await t.db.query(`UPDATE workflow_runs SET status = 'succeeded' WHERE id = $1`, [
      workflowRunId,
    ]);
    const stop = {
      action: 'workflow_control' as const,
      op: 'stop' as const,
      workflowId: 'nightly',
      name: 'Nightly',
      message: '',
      project: null,
    };
    const ended = await controlWorkflow(deps, { ...stop, workflowRunId });
    expect(ended.message).toBe('That Nightly workflow run had already ended.');
    await expect(
      controlWorkflow(deps, { ...stop, workflowId: 'weekly', name: 'Weekly', workflowRunId }),
    ).rejects.toThrow('That run of the Weekly workflow no longer exists.');
    await expect(controlWorkflow(deps, stop)).rejects.toThrow('This card has no workflow run.');
  });

  it('asks in Manual and saves the schedule after Allow', async () => {
    const result = await call('spark_workflow', {
      action: 'schedule',
      workflow: 'nightly',
      schedule: DAILY,
    });
    expect(result.text).toContain('waiting_for_user');
    expect((await pendingCard(t)).title).toBe('Schedule the Nightly workflow?');
    await confirmCard(t);
    expect((await getSchedule(t.db, t.workspaceId, 'nightly'))?.schedule).toMatchObject({
      every: 1,
      unit: 'days',
    });
  });

  it('asks in Auto after the turn read a web page', async () => {
    await crew.setRun('auto');
    await recordObservation(t.db, chat.runId, { source: 'web_page', label: 'web page (a.com)' });
    const result = await call('spark_workflow', { action: 'run', workflow: 'nightly' });
    expect(result.facts.outcome).toBe('waiting_for_user');
  });

  it('saves triggers at once in Bypass permissions', async () => {
    await crew.setRun('bypassPermissions');
    const result = await call('spark_workflow', {
      action: 'triggers',
      workflow: 'nightly',
      triggers: { commit: true },
    });
    expect(result.facts.outcome).toBe('done');
    expect((await getTriggers(t.db, t.workspaceId, 'nightly'))?.triggers.commit).toBe(true);
  });

  it('runs at once but asks before saving triggers for a device turn with Change settings off', async () => {
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'a'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [chat.runId, device]);
    await saveRemoteSwitches(t.db, t.workspaceId, { settings: false });
    await crew.setRun('bypassPermissions');

    const run = await call('spark_workflow', { action: 'run', workflow: 'Nightly' });
    expect(run.facts.outcome).toBe('done');
    const triggers = await call('spark_workflow', {
      action: 'triggers',
      workflow: 'nightly',
      triggers: { commit: true },
    });
    expect(triggers.facts.outcome).toBe('waiting_for_user');
    expect((await getTriggers(t.db, t.workspaceId, 'nightly'))?.triggers.commit).not.toBe(true);
  });

  it('refuses to run a workflow from a turn a workflow started', async () => {
    await crew.setRun('bypassPermissions', 'workflow');
    const result = await call('spark_workflow', { action: 'run', workflow: 'nightly' });
    expect(result.text).toContain('A turn a workflow started does not run workflows');
    expect(await agentRuns()).toHaveLength(0);
  });

  it('names the workflows when one is not found, and checks a schedule', async () => {
    const missing = await call('spark_workflow', { action: 'run', workflow: 'weekly' });
    expect(missing.text).toContain('Workflows: Nightly (nightly)');
    const bad = await call('spark_workflow', {
      action: 'schedule',
      workflow: 'nightly',
      schedule: { every: 0 },
    });
    expect(bad.text).toContain('Check schedule');
  });

  it('keeps triggers it was not asked to change', async () => {
    await crew.setRun('bypassPermissions');
    await call('spark_workflow', {
      action: 'triggers',
      workflow: 'nightly',
      triggers: { pullRequest: true },
    });
    await call('spark_workflow', {
      action: 'triggers',
      workflow: 'nightly',
      triggers: { commit: true },
    });
    expect((await getTriggers(t.db, t.workspaceId, 'nightly'))?.triggers).toMatchObject({
      pullRequest: true,
      commit: true,
    });
  });

  it('never changes whether steps may update the branch from its base', async () => {
    await crew.setRun('bypassPermissions');
    const stored = (await getTriggers(t.db, t.workspaceId, 'nightly'))?.triggers;
    await saveTriggers(t.db, t.workspaceId, 'nightly', {
      ...workflowTriggersSchema.parse(stored ?? {}),
      updateBase: true,
    });
    await call('spark_workflow', {
      action: 'triggers',
      workflow: 'nightly',
      triggers: { commit: true, updateBase: false },
    });
    expect((await getTriggers(t.db, t.workspaceId, 'nightly'))?.triggers).toMatchObject({
      commit: true,
      updateBase: true,
    });
  });

  it('stops only a running run of that workflow', async () => {
    await crew.setRun('bypassPermissions');
    const none = await call('spark_workflow', { action: 'stop', workflow: 'nightly' });
    expect(none.text).toContain('no such run that is running');
    const bad = await call('spark_workflow', { action: 'stop', workflow: 'nightly', run: 'x' });
    expect(bad.text).toContain('workflow run id');
  });

  it('shows the schedule, triggers and recent runs in spark_crew', async () => {
    await crew.setRun('bypassPermissions');
    await call('spark_workflow', { action: 'run', workflow: 'nightly' });
    const read = await call('spark_crew', { workflow: 'nightly' });
    expect(read.facts).toMatchObject({ schedule: null, triggers: null });
    expect(read.facts.recentRuns).toEqual([expect.objectContaining({ source: 'agent' })]);
  });
});
