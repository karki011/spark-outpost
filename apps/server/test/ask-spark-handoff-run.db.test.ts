import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  modeForLegacy,
  type SparkUsage,
  type Teammate,
  type WorkflowRun,
} from '@spark-outpost/contracts';
import { resolveRunTarget } from '../src/api/run-target.ts';
import { ensureAssistantChat } from '../src/companion/assistant.ts';
import { HANDOFF_TICKETS_READ } from '../src/crew-flows/handoff-tickets.ts';
import { startSparkJob } from '../src/crew-flows/start-run.ts';
import { STEP_TICKETS_INTRO } from '../src/crew-flows/step-prompt.ts';
import { workflowStore } from '../src/crew-flows/workflow-store.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { newId } from '../src/persistence/ids.ts';
import { turnObservations } from '../src/persistence/observations.ts';
import { publishReason } from '../src/workflow/publish-step-reason.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestApp, localClient } from './app-support.ts';
import { assistantRun, assistantScope, setActs } from './ask-spark-support.ts';
import { newSpark, recordOf, stepReply, useWorkflowsDir } from './crew-workflow-support.ts';
import {
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { gitRepo, openChat, removeRepo, repliesOf } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const git = promisify(execFile);
const TOOL = 'spark_hand_to_spark';
const REQUEST = 'Push the branch, open a pull request and fix the README.';
const BOT_SUMMARY = 'Summary of the Payroll chat: the vendor token is being rotated.';

let t: TestDb;
let root: string;
let chat: string;
let assistant: string;
let juniper: Teammate;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let worker: Worker | null = null;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  dropWorkflows = await useWorkflowsDir();
  await connectAgents(t);
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
  assistant = await ensureAssistantChat(t.db, t.workspaceId);
  await setActs(t, 'act');
  chat = await openChat(t, { root, level: 'full-auto' });
  await t.db.query('UPDATE conversations SET title = $2 WHERE id = $1', [chat, 'Billing export']);
  await updateChatSettings(t.db, chat, {
    provider: 'claude',
    level: 'full-auto',
    agentMode: modeForLegacy('claude', 'do', 'full-auto'),
  });
  juniper = await newSpark(t, 'Juniper');
  recorded = recordedHooks();
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await worker?.stop();
  worker = null;
  await t.cleanup();
  await removeRepo(root);
  await dropWorkflows();
});

async function linkTicket(key: string, title: string) {
  await t.db.query(
    `INSERT INTO tickets (workspace_id, source, key, title, status, status_name, url, updated_at)
     VALUES ($1, 'linear', $2, $3, 'in_progress', 'In Progress', 'https://linear.app/x', now())`,
    [t.workspaceId, key, title],
  );
  await t.db.query(
    `INSERT INTO conversation_tickets (conversation_id, workspace_id, source, ticket_key, state,
       linked_by)
     VALUES ($1, $2, 'linear', $3, 'linked', 'user')`,
    [chat, t.workspaceId, key],
  );
}

async function botSaid(text: string) {
  const earlier = await assistantRun(t, assistant, 'What happened in Payroll?');
  await t.db.query("UPDATE runs SET status = 'succeeded' WHERE id = $1", [earlier]);
  await t.db.query(
    `INSERT INTO messages (id, conversation_id, role, content, run_id)
     VALUES (gen_random_uuid(), $1, 'assistant', $2, $3)`,
    [assistant, text, earlier],
  );
}

async function handOff(): Promise<WorkflowRun> {
  const askRun = await assistantRun(
    t,
    assistant,
    'Have Juniper check the README in Billing export',
  );
  tools = await startSparkTools(t, assistantScope(assistant, askRun, recorded));
  const result = await tools.call(TOOL, { spark: 'Juniper', request: REQUEST, chat });
  const json = result.json() as { outcome: string; workflowRunId: string };
  expect(json.outcome).toBe('done');
  const { rows } = await t.db.query<{ run_id: string }>(
    'SELECT run_id FROM workflow_runs WHERE id = $1',
    [json.workflowRunId],
  );
  return (await recordOf(t, rows[0]!.run_id))!;
}

async function settled(run: WorkflowRun): Promise<WorkflowRun> {
  return eventually(async () => {
    const now = await recordOf(t, run.runId!);
    return now && now.status !== 'running' ? now : null;
  }, 60_000);
}

async function laneEnded(run: WorkflowRun) {
  return eventually(async () => {
    const { rows } = await t.db.query<{ status: string }>('SELECT status FROM runs WHERE id = $1', [
      run.runId,
    ]);
    return rows[0]?.status === 'succeeded' ? rows[0] : null;
  }, 60_000);
}

async function topLevelRuns(): Promise<string[]> {
  const { rows } = await t.db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL ORDER BY created_at`,
    [chat],
  );
  return rows.map((row) => row.id);
}

async function reportTurn(run: WorkflowRun) {
  return eventually(async () => {
    const { rows } = await t.db.query<{ id: string; status: string; source: string | null }>(
      `SELECT r.id, r.status, r.source FROM runs r
       WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL AND r.id <> $2
       ORDER BY r.created_at DESC LIMIT 1`,
      [chat, run.runId],
    );
    return rows[0]?.status === 'succeeded' ? rows[0] : null;
  }, 60_000);
}

async function chatReplies(): Promise<string[]> {
  const { rows } = await t.db.query<{ content: string }>(
    `SELECT content FROM messages WHERE conversation_id = $1 AND role = 'assistant'`,
    [chat],
  );
  return rows.map((row) => row.content);
}

describe('a job Ask Spark hands off into a Full auto chat', { timeout: 180_000 }, () => {
  it('keeps the reply in the run: no report, no turn of the chat’s agent, no file change', async () => {
    worker = startTurnWorker(t);
    const done = await settled(await handOff());

    expect(done).toMatchObject({ status: 'succeeded', source: 'assistant', kind: 'run' });
    const record = await t.db.query<{ edits: boolean; update_base: boolean }>(
      'SELECT edits, update_base FROM workflow_runs WHERE id = $1',
      [done.id],
    );
    expect(record.rows[0]).toEqual({ edits: false, update_base: false });

    const child = await t.db.query<{
      mode: string;
      source: string | null;
      spark: Record<string, unknown>;
    }>(`SELECT mode, source, route->'spark' AS spark FROM runs WHERE parent_run_id = $1`, [
      done.runId,
    ]);
    expect(child.rows).toHaveLength(1);
    expect(child.rows[0]!.mode).toBe('ask');
    expect(child.rows[0]!.spark).toMatchObject({ id: juniper.id, step: 'spark-job' });
    expect(child.rows[0]!.spark).not.toHaveProperty('edits');
    expect(child.rows[0]!.spark).not.toHaveProperty('updateBase');
    expect((await loadRunInput(t.db, done.runId!)).workflowLane).toBe(true);

    await laneEnded(done);
    const stored = await t.db.query<{ note: string | null; report: string | null }>(
      `SELECT s.note, w.report_message_id AS report FROM workflow_runs w
       JOIN workflow_run_steps s ON s.workflow_run_id = w.id WHERE w.id = $1`,
      [done.id],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]!.note).toContain(REQUEST);
    expect(stored.rows[0]!.report).toBeNull();
    const queued = await t.db.query(
      `SELECT 1 FROM chat_queue WHERE conversation_id = $1 AND origin = 'workflow'`,
      [chat],
    );
    expect(queued.rowCount).toBe(0);
    expect(await topLevelRuns()).toEqual([done.runId]);

    const status = await git('git', ['status', '--porcelain'], { cwd: root });
    expect(status.stdout).toBe('');
    const replies = await chatReplies();
    expect(replies.some((reply) => reply.includes('published='))).toBe(false);
    const ships = await t.db.query(
      `SELECT 1 FROM task_ships s JOIN tasks k ON k.id = s.task_id WHERE k.conversation_id = $1`,
      [chat],
    );
    expect(ships.rowCount).toBe(0);
    const [line] = await repliesOf(t, done.runId!);
    expect(line).toContain('Juniper');
  });

  it('still sends a chat agent’s Spark job back to the chat as a workflow report', async () => {
    worker = startTurnWorker(t);
    const started = await startSparkJob(
      {
        db: t.db,
        workspaceId: t.workspaceId,
        store: workflowStore(),
        runTarget: (id) => resolveRunTarget({ db: t.db, workspaceId: t.workspaceId }, id),
      },
      { sparkId: juniper.id, conversationId: chat, messageId: newId(), message: REQUEST },
    );
    const done = await settled((await recordOf(t, started.runId!))!);

    expect(done).toMatchObject({ status: 'succeeded', source: 'agent' });
    const report = await reportTurn(done);
    expect(report.source).toBe('workflow');
    const sent = await t.db.query<{ report: string | null }>(
      'SELECT report_message_id AS report FROM workflow_runs WHERE id = $1',
      [done.id],
    );
    expect(sent.rows[0]!.report).not.toBeNull();
    const reportInput = await loadRunInput(t.db, report.id);
    expect(reportInput).toMatchObject({ mode: 'do', level: 'full-auto' });
    expect(publishReason(reportInput)).toBeNull();
  });

  it('gives the Spark the chat’s linked tickets and never Ask Spark’s earlier reply', async () => {
    await linkTicket('ENG-42', 'Export fails on empty months');
    await botSaid(BOT_SUMMARY);
    worker = startTurnWorker(t);
    const done = await settled(await handOff());

    const reply = await stepReply(t, done, 'spark-job');
    const prompt = reply.slice(reply.indexOf('prompt='));
    expect(prompt).toContain(REQUEST);
    expect(prompt).toContain(STEP_TICKETS_INTRO);
    expect(prompt).toContain('- ENG-42 Export fails on empty months https://linear.app/x');
    expect(prompt).not.toContain('vendor token');
    expect(prompt).not.toContain('Payroll');
    expect(await turnObservations(t.db, done.steps[0]!.runId!)).toEqual([
      { source: 'private_data', label: HANDOFF_TICKETS_READ },
    ]);
  });

  it('records no work-data read when the chat has no linked ticket', async () => {
    worker = startTurnWorker(t);
    const done = await settled(await handOff());

    expect(await turnObservations(t.db, done.runId!)).toEqual([]);
  });

  it('shows in the Spark’s usage as a job Ask Spark asked for', async () => {
    worker = startTurnWorker(t);
    const done = await settled(await handOff());

    const client = localClient(createTestApp(t, { fixedRunProvider: null }));
    const response = await client.get(`/api/teammates/${juniper.id}/usage`);
    expect(response.status).toBe(200);
    const usage = response.body as SparkUsage;
    const stepRunId = done.steps[0]!.runId;
    expect(usage.recent.find((entry) => entry.id === stepRunId)).toMatchObject({
      kind: 'job',
      requestedBy: 'assistant',
      conversationId: chat,
    });
    expect(usage.jobs.count).toBe(1);
    expect(usage.steps.count).toBe(0);
    const parent = await t.db.query<{ source: string | null }>(
      'SELECT source FROM runs WHERE id = $1',
      [done.runId],
    );
    expect(parent.rows[0]!.source).toBe('workflow');
  });
});
