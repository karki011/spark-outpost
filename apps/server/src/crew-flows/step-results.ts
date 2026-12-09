import {
  STEP_RESULT_TEXT_MAX,
  stepRefusalSchema,
  workflowStepOutcomeSchema,
  type StepRefusal,
  type WorkflowStepOutcome,
  type WorkflowStepState,
} from '@spark-outpost/contracts';
import { z } from 'zod';
import type { Queryable } from '../persistence/db.ts';

export const NOT_CHECKED_MAX = 20;

export interface StepResult {
  stepId: string;
  runId: string | null;
  state: WorkflowStepState;
  outcome: WorkflowStepOutcome | null;
  notChecked: string[];
  refused: StepRefusal[];
}

interface StepReport {
  outcome: WorkflowStepOutcome | null;
  notChecked: string[];
}

const notCheckedSchema = z.array(z.string());
const refusedSchema = z.array(z.unknown());

const clip = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, STEP_RESULT_TEXT_MAX);

export function storedNotChecked(value: unknown): string[] {
  const parsed = notCheckedSchema.safeParse(value);
  return parsed.success ? parsed.data.map(clip).filter(Boolean) : [];
}

export function storedRefusals(value: unknown): StepRefusal[] {
  const parsed = refusedSchema.safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.flatMap((entry) => {
    const refusal = stepRefusalSchema.safeParse(entry);
    return refusal.success ? [refusal.data] : [];
  });
}

export function storedOutcome(value: unknown): WorkflowStepOutcome | null {
  const parsed = workflowStepOutcomeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function recordStepRefusal(
  db: Queryable,
  runId: string,
  refusal: StepRefusal,
): Promise<void> {
  const entry = { what: clip(refusal.what), reason: clip(refusal.reason) };
  await db.query(
    `UPDATE workflow_run_steps SET refused = refused || jsonb_build_array($2::jsonb)
     WHERE run_id = $1`,
    [runId, JSON.stringify(entry)],
  );
}

interface ResultRow {
  step_id: string;
  run_id: string | null;
  state: WorkflowStepState;
  outcome: unknown;
  not_checked: unknown;
  refused: unknown;
}

export async function workflowStepResults(
  db: Queryable,
  workflowRunId: string,
): Promise<StepResult[]> {
  const { rows } = await db.query<ResultRow>(
    `SELECT step_id, run_id, state, outcome, not_checked, refused FROM workflow_run_steps
     WHERE workflow_run_id = $1 ORDER BY position`,
    [workflowRunId],
  );
  return rows.map((row) => ({
    stepId: row.step_id,
    runId: row.run_id,
    state: row.state,
    outcome: storedOutcome(row.outcome),
    notChecked: storedNotChecked(row.not_checked),
    refused: storedRefusals(row.refused),
  }));
}

const MARKUP = String.raw`[\s>#*_\x60+-]*`;
const EMPHASIS = String.raw`[*_\x60]*`;
const RESULT_LINE = new RegExp(
  `^${MARKUP}result${EMPHASIS}\\s*:${EMPHASIS}\\s*${EMPHASIS}(done|partial|blocked)\\b`,
  'i',
);
const NOT_CHECKED_LINE = new RegExp(`^${MARKUP}not checked${EMPHASIS}\\s*:${EMPHASIS}(.*)$`, 'i');
const NOTHING = /^[*_`]*(none|nothing|n\/a|-+)\.?[*_`]*$/i;

export function parseStepReport(reply: string | null): StepReport {
  const lines = (reply ?? '').split('\n');
  const resultAt = lines.findLastIndex((line) => RESULT_LINE.test(line));
  if (resultAt < 0) return { outcome: null, notChecked: [] };
  const outcome = RESULT_LINE.exec(lines[resultAt]!)![1]!.toLowerCase() as WorkflowStepOutcome;
  const listed = lines
    .slice(resultAt + 1)
    .map((line) => NOT_CHECKED_LINE.exec(line)?.[1])
    .find((items) => items !== undefined);
  const notChecked = (listed ?? '')
    .split(';')
    .map(clip)
    .filter((item) => item && !NOTHING.test(item))
    .slice(0, NOT_CHECKED_MAX);
  return { outcome, notChecked };
}

export const UNREPORTED = 'The step did not report its result';

export async function settleStepResult(
  db: Queryable,
  workflowRunId: string,
  stepId: string,
  reply: string | null,
): Promise<void> {
  const report = parseStepReport(reply);
  const outcome = report.outcome ?? 'partial';
  const notChecked = report.outcome ? report.notChecked : [UNREPORTED];
  await db.query(
    `UPDATE workflow_run_steps SET
       outcome = CASE
         WHEN $3::text IN ('blocked', 'partial') THEN $3::text
         WHEN jsonb_array_length(refused) > 0 THEN 'partial'
         WHEN jsonb_array_length($4::jsonb) > 0 THEN 'partial'
         ELSE 'done' END,
       not_checked = $4::jsonb
     WHERE workflow_run_id = $1 AND step_id = $2`,
    [workflowRunId, stepId, outcome, JSON.stringify(notChecked)],
  );
}

function resultLine(result: StepResult): string {
  const parts = [`Step ${result.stepId}: ${result.outcome ?? result.state}.`];
  if (result.notChecked.length > 0) parts.push(`Not checked: ${result.notChecked.join('; ')}.`);
  if (result.refused.length > 0) {
    const refused = result.refused.map((entry) => `${entry.what} (${entry.reason})`).join('; ');
    parts.push(`Spark refused: ${refused}.`);
  }
  return parts.join(' ');
}

export function stepResultsBlock(results: readonly StepResult[]): string[] {
  const lines = results.map(resultLine);
  if (lines.length === 0) return [];
  return [
    'What Spark recorded for those steps (their result, what they did not check, and what Spark refused them):',
    ...lines.map((line) => `- ${line}`),
  ];
}
