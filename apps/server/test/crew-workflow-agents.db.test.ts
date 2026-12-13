import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorkflowAgent, WorkflowStep } from '@spark-outpost/contracts';
import { workflowRunForTurn } from '../src/crew-flows/run-records.ts';
import { notSetUp } from '../src/crew-flows/step-agent.ts';
import { workspaceSparkIds } from '../src/crew-flows/step-sparks.ts';
import { workflowStore } from '../src/crew-flows/workflow-store.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { newSpark, recordOf, statesOf, useWorkflowsDir } from './crew-workflow-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import {
  allowOnce,
  driveToEnd,
  gitRepo,
  openChat,
  removeRepo,
  sendMessage,
} from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let root: string;
let harness: Worker | null = null;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  dropWorkflows = await useWorkflowsDir();
  await connectAgents(t);
  harness = startTurnWorker(t);
});

afterEach(async () => {
  await harness?.stop();
  harness = null;
  await t.cleanup();
  await removeRepo(root);
  await dropWorkflows();
});

async function saveWith(id: string, steps: WorkflowStep[], agent?: WorkflowAgent) {
  const sparkIds = await workspaceSparkIds(t.db, t.workspaceId);
  const workflow = { id, name: `Flow ${id}`, steps, ...(agent ? { agent } : {}) };
  await workflowStore().save(workflow, null, sparkIds);
}

function plain(id: string, sparkId: string, extra: Partial<WorkflowStep> = {}): WorkflowStep {
  return { id, sparkId, prompt: '', dependsOn: [], join: 'all', onFailure: 'continue', ...extra };
}

async function runFlow(text: string) {
  const conversationId = await openChat(t, { root, level: 'hands-off' });
  const runId = await sendMessage(t, conversationId, text);
  await driveToEnd(t, conversationId, runId, allowOnce, 60_000);
  return { runId, record: await recordOf(t, runId) };
}

interface StepRunRow {
  provider: string;
  model: string | null;
  agent_from: string | null;
}

async function stepRuns(parentRunId: string): Promise<Record<string, StepRunRow>> {
  const { rows } = await t.db.query<StepRunRow & { step: string }>(
    `SELECT provider, model, route->'spark'->>'step' AS step,
       route->'spark'->>'agentFrom' AS agent_from
     FROM runs WHERE parent_run_id = $1`,
    [parentRunId],
  );
  return Object.fromEntries(rows.map(({ step, ...row }) => [step, row]));
}

describe('workflow agent overrides', () => {
  it('runs each step on the step override, else the workflow default, and records the source', async () => {
    const pip = await newSpark(t, 'Pip', { provider: 'claude', model: 'opus[1m]' });
    await saveWith(
      'review',
      [plain('map', pip.id), plain('warden', pip.id, { agent: { model: 'haiku' } })],
      { model: 'sonnet' },
    );

    const { runId, record } = await runFlow('@review go');

    expect(statesOf(record)).toEqual({ map: 'succeeded', warden: 'succeeded' });
    expect(await stepRuns(runId)).toEqual({
      map: { provider: 'claude', model: 'sonnet', agent_from: 'workflow' },
      warden: { provider: 'claude', model: 'haiku', agent_from: 'step' },
    });
    const turn = await workflowRunForTurn(t.db, runId);
    const stored = turn?.workflow.steps.find((entry) => entry.id === 'warden');
    expect(stored?.agents?.map((layer) => layer.from)).toEqual(['step', 'workflow']);
  }, 90_000);

  it('moves a step to another agent', async () => {
    const pip = await newSpark(t, 'Pip', { provider: 'claude' });
    await saveWith('swap', [plain('look', pip.id, { agent: { provider: 'codex' } })]);

    const { runId } = await runFlow('@swap go');

    expect((await stepRuns(runId)).look).toMatchObject({ provider: 'codex', agent_from: 'step' });
  }, 90_000);

  it('fails a step whose agent isn’t set up, says why and starts no agent for it', async () => {
    const pip = await newSpark(t, 'Pip', { provider: 'claude' });
    await saveWith('gone', [
      plain('first', pip.id, { agent: { provider: 'zai' } }),
      plain('second', pip.id),
    ]);

    const { runId, record } = await runFlow('@gone go');

    expect(statesOf(record)).toEqual({ first: 'failed', second: 'succeeded' });
    const first = record?.steps.find((entry) => entry.stepId === 'first');
    expect(first?.note).toBe(notSetUp('Z.ai (GLM)'));
    expect(first?.failedAgent).toEqual({ provider: 'zai', from: 'step' });
    expect(record?.steps.find((entry) => entry.stepId === 'second')?.failedAgent).toBeNull();
    expect(Object.keys(await stepRuns(runId))).toEqual(['second']);
  }, 90_000);
});
