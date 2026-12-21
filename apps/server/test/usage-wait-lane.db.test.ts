import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { getRun } from '../src/persistence/runs.ts';
import { usageWaitOf } from '../src/persistence/usage-waits.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark, statesOf, step, stepReply, useWorkflowsDir } from './crew-workflow-support.ts';
import { createTestDb, eventTypes, eventually, type TestDb } from './support.ts';
import { gitRepo, openChat, removeRepo } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let root: string;
let chat: string;
let folder: string;
let armed: string;
let client: ReturnType<typeof localClient>;
let harness: Worker | null = null;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  folder = await mkdtemp(join(tmpdir(), 'spark-usage-lane-'));
  armed = join(folder, 'armed');
  dropWorkflows = await useWorkflowsDir();
  await connectAgents(t);
  client = localClient(createTestApp(t, { fixedRunProvider: null }));
  chat = await openChat(t, { root });
});

afterEach(async () => {
  await harness?.stop();
  harness = null;
  await t.cleanup();
  await removeRepo(root);
  await rm(folder, { recursive: true, force: true });
  await dropWorkflows();
});

async function limitedReview(): Promise<WorkflowRun> {
  const pip = await newSpark(t, 'Pip');
  const workflow = {
    id: 'review',
    name: 'Review',
    steps: [
      step('read', pip.id, { prompt: 'Read the notes.' }),
      step('verdict', pip.id, { dependsOn: ['read'], prompt: 'Give a verdict #usagelimitonce' }),
    ],
  };
  await client.send('put', '/api/workflows/review', { workflow, baseHash: null }).expect(200);
  await writeFile(armed, '');
  const started = await client
    .send('post', '/api/workflows/review/runs', { conversationId: chat })
    .expect(201);
  return started.body as WorkflowRun;
}

async function recordOf(id: string): Promise<WorkflowRun> {
  return (await client.get(`/api/workflow-runs/${id}`)).body as WorkflowRun;
}

const heldRecord = (id: string) =>
  eventually(async () => {
    const run = await recordOf(id);
    return run.usageWaitUntil ? run : null;
  }, 60_000);

const settled = (id: string) =>
  eventually(async () => {
    const run = await recordOf(id);
    return run.status === 'running' ? null : run;
  }, 60_000);

async function makeAvailable(runId: string): Promise<void> {
  await t.db.query(`UPDATE jobs SET available_at = now() - interval '1 second' WHERE run_id = $1`, [
    runId,
  ]);
}

describe('a workflow run whose step reaches the usage limit', { timeout: 120_000 }, () => {
  it('waits, reruns the limited step after the reset and finishes once', async () => {
    const run = await limitedReview();
    const laneRunId = run.runId!;
    await t.db.query('UPDATE runs SET usage_waits = 2 WHERE id = $1', [laneRunId]);
    harness = startTurnWorker(t, { agentEnv: { FAKE_ACP_USAGE_LIMIT_ONCE: armed } });

    const held = await heldRecord(run.id);
    expect(held.status).toBe('running');
    expect(statesOf(held)).toEqual({ read: 'succeeded', verdict: 'waiting' });
    expect(held.steps.find((entry) => entry.stepId === 'verdict')?.runId).toBeNull();
    expect((await getRun(t.db, laneRunId))?.status).toBe('queued');
    expect((await usageWaitOf(t.db, laneRunId)).waits).toBe(1);

    await makeAvailable(laneRunId);
    const done = await settled(run.id);

    expect(done.status).toBe('succeeded');
    expect(done.usageWaitUntil).toBeUndefined();
    expect(statesOf(done)).toEqual({ read: 'succeeded', verdict: 'succeeded' });
    expect(await stepReply(t, done, 'verdict')).toContain('Finished after the reset');
    const laneEnd = await eventually(async () => {
      const lane = await getRun(t.db, laneRunId);
      return lane?.finishedAt ? lane : null;
    });
    expect(laneEnd.status).toBe('succeeded');
    const types = await eventTypes(t.db, laneRunId);
    expect(types.filter((type) => type === 'RUN_FINISHED')).toHaveLength(1);
  });

  it('is cancelled by Stop while it waits, with the waiting step skipped', async () => {
    const run = await limitedReview();
    harness = startTurnWorker(t, { agentEnv: { FAKE_ACP_USAGE_LIMIT_ONCE: armed } });
    await heldRecord(run.id);

    const stopped = await client.send('post', `/api/workflow-runs/${run.id}/stop`, {}).expect(200);

    const record = stopped.body as WorkflowRun;
    expect(record.status).toBe('cancelled');
    expect(record.usageWaitUntil).toBeUndefined();
    expect(statesOf(record)).toEqual({ read: 'succeeded', verdict: 'skipped' });
    expect((await getRun(t.db, run.runId!))?.status).toBe('cancelled');
    const job = await t.db.query<{ status: string }>('SELECT status FROM jobs WHERE run_id = $1', [
      run.runId,
    ]);
    expect(job.rows[0]?.status).toBe('done');
  });
});
