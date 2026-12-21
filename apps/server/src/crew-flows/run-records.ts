import {
  mergeCostSource,
  sparkAssignmentsSchema,
  type SparkAssignment,
  type WorkflowTriggerKind,
  expandedWorkflowSchema,
  type ExpandedWorkflow,
  type CostSource,
  type WorkflowRun,
  type WorkflowRunKind,
  type WorkflowRunSource,
  type WorkflowRunSpend,
  type WorkflowRunStatus,
  type WorkflowRunStep,
  type WorkflowStepState,
} from '@spark-outpost/contracts';
import { storedFailedStepAgent } from './failed-step-agent.ts';
import type { Queryable } from '../persistence/db.ts';
import { storedNotChecked, storedOutcome, storedRefusals } from './step-results.ts';
import { usageWaitsOf, withUsageWait } from './run-usage-waits.ts';

export const STEP_OUTCOME_UNKNOWN = 'Outcome unknown: the worker stopped while this step ran.';

export interface NewWorkflowRun {
  id: string;
  workspaceId: string;
  workflow: ExpandedWorkflow;
  kind: WorkflowRunKind;
  source: WorkflowRunSource;
  conversationId: string;
  runId: string | null;
  message: string;
  continues: boolean;
  oneSpark?: boolean;
  triggerKind?: WorkflowTriggerKind;
  diffHash?: string | null;
  edits?: boolean;
  gatesRunId?: string;
  pull?: string;
  assignments?: readonly SparkAssignment[];
}

async function announce(db: Queryable, workflowRunId: string): Promise<void> {
  await db.query(
    `SELECT pg_notify('changes', json_build_object(
       'kind', 'workflow_run', 'conversationId', conversation_id, 'runId', run_id)::text)
     FROM workflow_runs WHERE id = $1`,
    [workflowRunId],
  );
}

const PULL_URL = /https?:\/\/([^\s/]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/;
const PULL_HOST = /^[a-z0-9.-]+(:\d+)?$/;

export function pullNamedIn(message: string): string | null {
  const found = PULL_URL.exec(message);
  return found ? `${found[2]}/${found[3]}#${found[4]}` : null;
}

export function pullHostNamedIn(message: string): string | null {
  const host = PULL_URL.exec(message)?.[1]
    ?.toLowerCase()
    .replace(/^www\./, '');
  return host && PULL_HOST.test(host) ? host : null;
}

async function pullOfRun(db: Queryable, run: NewWorkflowRun): Promise<string | null> {
  const named = pullNamedIn(run.message);
  if (named) return named;
  const { rows } = await db.query<{ pull: string }>(
    `SELECT owner || '/' || repo || '#' || number AS pull FROM pr_watches
     WHERE conversation_id = $1 AND workspace_id = $2 AND pr_state = 'open'
     ORDER BY updated_at DESC LIMIT 1`,
    [run.conversationId, run.workspaceId],
  );
  return rows[0]?.pull ?? null;
}

export async function insertWorkflowRun(db: Queryable, run: NewWorkflowRun): Promise<boolean> {
  const inserted = await db.query(
    `INSERT INTO workflow_runs (id, workspace_id, workflow_id, workflow_name, definition, kind,
       source, conversation_id, run_id, message, continues, one_spark, trigger_kind, diff_hash,
       edits, gates_run_id, pull_id, update_base, assignments, launch_project, launch_branch)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
       $18 AND COALESCE((SELECT t.update_base FROM workflow_triggers t
         WHERE t.workspace_id = $2 AND t.workflow_id = $3), false), $19, place.name, place.branch
     FROM (SELECT $8::uuid AS chat_id) origin
     LEFT JOIN LATERAL (
       SELECT p.name, cw.branch
       FROM conversation_projects cp JOIN projects p ON p.id = cp.project_id
       LEFT JOIN chat_worktrees cw ON cw.conversation_id = cp.conversation_id
         AND cw.project_id = cp.project_id AND cw.removed_at IS NULL
       WHERE cp.conversation_id = origin.chat_id AND p.workspace_id = $2
       ORDER BY cp.position, cp.created_at LIMIT 1
     ) place ON true
     ON CONFLICT (run_id) DO NOTHING`,
    [
      run.id,
      run.workspaceId,
      run.workflow.id,
      run.workflow.name,
      JSON.stringify(run.workflow),
      run.kind,
      run.source,
      run.conversationId,
      run.runId,
      run.message,
      run.continues,
      run.oneSpark === true,
      run.triggerKind ?? null,
      run.diffHash ?? null,
      run.edits === true,
      run.gatesRunId ?? null,
      run.pull ?? (run.kind === 'run' ? await pullOfRun(db, run) : null),
      run.kind === 'run' && run.triggerKind !== 'before_publish',
      JSON.stringify(run.assignments ?? []),
    ],
  );
  if (inserted.rowCount !== 1) return false;
  await db.query(
    `INSERT INTO workflow_run_steps (workflow_run_id, step_id, position, spark_id)
     SELECT $1, step->>'id', position - 1, (step->>'sparkId')::uuid
     FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS listed (step, position)`,
    [run.id, JSON.stringify(run.workflow.steps)],
  );
  await announce(db, run.id);
  return true;
}

export interface RunRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  definition: unknown;
  kind: WorkflowRunKind;
  source: WorkflowRunSource;
  status: WorkflowRunStatus;
  conversation_id: string | null;
  run_id: string | null;
  gates_run_id: string | null;
  trigger_kind: WorkflowTriggerKind | null;
  edits: boolean;
  update_base: boolean;
  message: string;
  continues: boolean;
  stopped_by: string | null;
  pull_id: string | null;
  report_message_id: string | null;
  assignments: unknown;
  started_at: Date;
  finished_at: Date | null;
}

interface StepRow {
  workflow_run_id: string;
  step_id: string;
  depends_on: string[] | null;
  spark_id: string;
  state: WorkflowStepState;
  run_id: string | null;
  note: string | null;
  outcome: unknown;
  not_checked: unknown;
  refused: unknown;
  failed_agent?: unknown;
  started_at: Date | null;
  finished_at: Date | null;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function toStep(row: StepRow): WorkflowRunStep {
  return {
    stepId: row.step_id,
    sparkId: row.spark_id,
    dependsOn: row.depends_on ?? [],
    state: row.state,
    runId: row.run_id,
    note: row.note,
    outcome: storedOutcome(row.outcome),
    notChecked: storedNotChecked(row.not_checked),
    refused: storedRefusals(row.refused),
    failedAgent: storedFailedStepAgent(row.failed_agent),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
  };
}

interface SpendRow {
  owner: string;
  tokens: number | null;
  cost_usd: string | null;
  cost_source: CostSource | null;
}

const NO_SPEND: WorkflowRunSpend = { tokens: 0, costUsd: null, costSource: null };

function addSpend(total: WorkflowRunSpend, row: SpendRow): WorkflowRunSpend {
  if (row.cost_usd === null) return { ...total, tokens: total.tokens + (row.tokens ?? 0) };
  return {
    tokens: total.tokens + (row.tokens ?? 0),
    costUsd: (total.costUsd ?? 0) + Number(row.cost_usd),
    costSource: mergeCostSource(total.costSource, row.cost_source ?? 'reported'),
  };
}

function toRun(row: RunRow, steps: readonly StepRow[], spend: readonly SpendRow[]): WorkflowRun {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    workflowName: row.workflow_name,
    kind: row.kind,
    source: row.source,
    status: row.status,
    conversationId: row.conversation_id,
    pull: row.pull_id,
    runId: row.run_id ?? row.gates_run_id,
    reportMessageId: row.report_message_id,
    stoppedBy: row.stopped_by,
    steps: steps.filter((step) => step.workflow_run_id === row.id).map(toStep),
    spend: spend.filter((entry) => entry.owner === row.id).reduce(addSpend, NO_SPEND),
    startedAt: row.started_at.toISOString(),
    finishedAt: iso(row.finished_at),
  };
}

async function stepsOf(db: Queryable, ids: readonly string[]): Promise<StepRow[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<StepRow>(
    `SELECT s.*, (
       SELECT ARRAY(SELECT jsonb_array_elements_text(step->'dependsOn'))
       FROM workflow_runs w, jsonb_array_elements(w.definition->'steps') AS step
       WHERE w.id = s.workflow_run_id AND step->>'id' = s.step_id LIMIT 1
     ) AS depends_on
     FROM workflow_run_steps s WHERE s.workflow_run_id = ANY($1::uuid[])
     ORDER BY s.workflow_run_id, s.position`,
    [ids],
  );
  return rows;
}

async function spendOf(db: Queryable, ids: readonly string[]): Promise<SpendRow[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<SpendRow>(
    `SELECT s.workflow_run_id::text AS owner,
       COALESCE(r.total_tokens, r.input_tokens + r.output_tokens) AS tokens,
       r.cost_usd, r.cost_source
     FROM workflow_run_steps s JOIN runs r ON r.id = s.run_id
     WHERE s.workflow_run_id = ANY($1::uuid[])`,
    [ids],
  );
  return rows;
}

export async function assembleRuns(db: Queryable, rows: readonly RunRow[]): Promise<WorkflowRun[]> {
  const ids = rows.map((row) => row.id);
  const steps = await stepsOf(db, ids);
  const spend = await spendOf(db, ids);
  const waits = await usageWaitsOf(
    db,
    rows.map((row) => row.run_id),
  );
  return rows.map((row) => withUsageWait(toRun(row, steps, spend), waits));
}

export async function getWorkflowRun(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<WorkflowRun | null> {
  const { rows } = await db.query<RunRow>(
    'SELECT * FROM workflow_runs WHERE id = $1 AND workspace_id = $2',
    [id, workspaceId],
  );
  return (await assembleRuns(db, rows))[0] ?? null;
}

export async function getWorkflowRunOfTurn(
  db: Queryable,
  workspaceId: string,
  turnRunId: string,
): Promise<WorkflowRun | null> {
  const { rows } = await db.query<RunRow>(
    `SELECT * FROM workflow_runs
     WHERE (run_id = $1 OR gates_run_id = $1) AND workspace_id = $2
     ORDER BY started_at DESC, id LIMIT 1`,
    [turnRunId, workspaceId],
  );
  return (await assembleRuns(db, rows))[0] ?? null;
}

export const WORKFLOW_RUNS_PAGE = 100;

export async function listWorkflowRuns(
  db: Queryable,
  workspaceId: string,
  workflowId: string,
  remote = false,
): Promise<WorkflowRun[]> {
  const { rows } = await db.query<RunRow>(
    `SELECT * FROM workflow_runs WHERE workspace_id = $1 AND workflow_id = $2 AND (kind = 'run' OR (kind = 'review' AND NOT $4::boolean))
     ORDER BY started_at DESC, id LIMIT $3`,
    [workspaceId, workflowId, WORKFLOW_RUNS_PAGE, remote],
  );
  return assembleRuns(db, rows);
}

export async function earlierRunsInChat(
  db: Queryable,
  workspaceId: string,
  current: WorkflowRun,
  limit: number,
): Promise<WorkflowRun[]> {
  const { rows } = await db.query<RunRow>(
    `SELECT w.* FROM workflow_runs w JOIN runs r ON r.id = w.run_id
     WHERE w.workspace_id = $1 AND w.workflow_id = $2 AND w.conversation_id = $3 AND w.id <> $4
       AND w.kind = 'run' AND w.status <> 'running' AND COALESCE(r.route ? 'workflowLane', false)
       AND w.started_at < (SELECT started_at FROM workflow_runs WHERE id = $4)
     ORDER BY w.started_at DESC, w.id DESC LIMIT $5`,
    [workspaceId, current.workflowId, current.conversationId, current.id, limit],
  );
  return (await assembleRuns(db, rows)).reverse();
}

export interface TurnWorkflowRun {
  run: WorkflowRun;
  workflow: ExpandedWorkflow;
  message: string;
  continues: boolean;
  edits: boolean;
  updateBase: boolean;
  triggerKind: WorkflowTriggerKind | null;
  assignments: SparkAssignment[];
}

async function turnRunOf(db: Queryable, row: RunRow | undefined) {
  if (!row) return null;
  const [run] = await assembleRuns(db, [row]);
  const workflow = expandedWorkflowSchema.safeParse(row.definition);
  if (!run || !workflow.success) return null;
  return {
    run,
    workflow: workflow.data,
    message: row.message,
    continues: row.continues,
    edits: row.edits,
    updateBase: row.update_base,
    triggerKind: row.trigger_kind,
    assignments: sparkAssignmentsSchema.catch([]).parse(row.assignments),
  };
}

export async function workflowRunForTurn(
  db: Queryable,
  runId: string,
): Promise<TurnWorkflowRun | null> {
  const { rows } = await db.query<RunRow>('SELECT * FROM workflow_runs WHERE run_id = $1', [runId]);
  return turnRunOf(db, rows[0]);
}

export async function workflowRunById(db: Queryable, id: string): Promise<TurnWorkflowRun | null> {
  const { rows } = await db.query<RunRow>('SELECT * FROM workflow_runs WHERE id = $1', [id]);
  return turnRunOf(db, rows[0]);
}

export async function turnOffEdits(db: Queryable, id: string): Promise<void> {
  await db.query('UPDATE workflow_runs SET edits = false, update_base = false WHERE id = $1', [id]);
}

export async function recordBlocking(db: Queryable, id: string, blocking: number): Promise<void> {
  await db.query('UPDATE workflow_runs SET blocking = $2 WHERE id = $1', [id, blocking]);
}

export async function startStep(
  db: Queryable,
  workflowRunId: string,
  stepId: string,
  runId: string,
): Promise<void> {
  await db.query(
    `UPDATE workflow_run_steps SET state = 'running', run_id = $3, started_at = now()
     WHERE workflow_run_id = $1 AND step_id = $2 AND state = 'waiting'`,
    [workflowRunId, stepId, runId],
  );
  await announce(db, workflowRunId);
}

export async function settleStep(
  db: Queryable,
  workflowRunId: string,
  stepId: string,
  state: Exclude<WorkflowStepState, 'waiting' | 'running'>,
  note: string | null,
): Promise<void> {
  await db.query(
    `UPDATE workflow_run_steps SET state = $3, note = $4, finished_at = now()
     WHERE workflow_run_id = $1 AND step_id = $2 AND state IN ('waiting', 'running')`,
    [workflowRunId, stepId, state, note],
  );
  await announce(db, workflowRunId);
}

export async function finishWorkflowRun(
  db: Queryable,
  id: string,
  status: Exclude<WorkflowRunStatus, 'running'>,
  stoppedBy: string | null,
): Promise<void> {
  await db.query(
    `UPDATE workflow_runs SET status = $2, stopped_by = $3, finished_at = now()
     WHERE id = $1 AND status = 'running'`,
    [id, status, stoppedBy],
  );
  await announce(db, id);
}

export async function settleStrandedRuns(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ id: string; status: string | null }>(
    `SELECT w.id, r.status FROM workflow_runs w
     LEFT JOIN runs r ON r.id = COALESCE(w.run_id, w.gates_run_id)
     WHERE w.status = 'running'
       AND (r.id IS NULL OR r.status IN ('succeeded', 'failed', 'cancelled', 'outcome_unknown'))`,
  );
  for (const { id, status } of rows) {
    await db.query(
      `UPDATE workflow_run_steps s
       SET state = CASE seen.status WHEN 'succeeded' THEN 'succeeded'
                     WHEN 'cancelled' THEN 'cancelled' ELSE 'failed' END,
           note = CASE WHEN seen.status IN ('succeeded', 'cancelled', 'failed')
                    THEN COALESCE(s.note, seen.error) ELSE $2 END,
           finished_at = now()
       FROM (
         SELECT own.step_id, child.status, child.error
         FROM workflow_run_steps own LEFT JOIN runs child ON child.id = own.run_id
         WHERE own.workflow_run_id = $1
       ) AS seen
       WHERE s.workflow_run_id = $1 AND s.step_id = seen.step_id AND s.state = 'running'`,
      [id, STEP_OUTCOME_UNKNOWN],
    );
    await db.query(
      `UPDATE workflow_run_steps SET state = 'skipped', finished_at = now()
       WHERE workflow_run_id = $1 AND state = 'waiting'`,
      [id],
    );
    const settled = status === 'failed' || status === 'cancelled' ? status : 'outcome_unknown';
    await finishWorkflowRun(db, id, settled, null);
  }
  return rows.length;
}

export async function recordReport(
  db: Queryable,
  id: string,
  report: { messageId: string; note: string },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE workflow_runs SET report_message_id = $2, report_note = $3
     WHERE id = $1 AND report_message_id IS NULL`,
    [id, report.messageId, report.note],
  );
  if (rowCount === 1) await announce(db, id);
  return rowCount === 1;
}

export async function reportNoteOfTurn(db: Queryable, turnRunId: string): Promise<string | null> {
  const { rows } = await db.query<{ report_note: string | null }>(
    `SELECT w.report_note FROM workflow_runs w
     JOIN runs r ON r.user_message_id = w.report_message_id
     WHERE r.id = $1 AND r.parent_run_id IS NULL`,
    [turnRunId],
  );
  return rows[0]?.report_note ?? null;
}

export async function workflowRunningInLane(
  db: Queryable,
  conversationId: string,
): Promise<{ id: string; name: string; source: WorkflowRunSource } | null> {
  const { rows } = await db.query<{ id: string; name: string; source: WorkflowRunSource }>(
    `SELECT w.id, w.workflow_name AS name, w.source FROM workflow_runs w
     JOIN runs r ON r.id = w.run_id
     WHERE w.conversation_id = $1 AND w.status = 'running' AND r.route ? 'workflowLane'
       AND r.status IN ('queued', 'running', 'awaiting_approval')
     ORDER BY w.started_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

export async function moveReportToTurn(
  db: Queryable,
  fromRunId: string,
  toMessageId: string,
): Promise<void> {
  await db.query(
    `UPDATE workflow_runs SET report_message_id = $2
     WHERE report_message_id = (SELECT user_message_id FROM runs WHERE id = $1)`,
    [fromRunId, toMessageId],
  );
}
