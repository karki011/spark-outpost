import { clipAtWord, type WorkflowRun } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { recordObservation } from '../persistence/observations.ts';
import { earlierRunsInChat, type TurnWorkflowRun } from './run-records.ts';
import { isScheduled } from './step-place.ts';
import { findingLines, type StepNote } from './step-prompt.ts';

const PREVIOUS_RUNS_MAX = 5;
const FINDING_MAX = 400;

function timeOf(run: WorkflowRun): string {
  return `${run.startedAt.slice(0, 16).replace('T', ' ')} UTC`;
}

function lastStepNotes(run: WorkflowRun): StepNote[] {
  const ran = run.steps.filter((step) => step.runId !== null);
  const needed = new Set(ran.flatMap((step) => step.dependsOn));
  return run.steps.map((step) => ({
    stepId: step.stepId,
    who: step.stepId,
    state: step.state,
    note: step.note,
    last: !needed.has(step.stepId),
  }));
}

function linesOf(run: WorkflowRun): string[] {
  const at = timeOf(run);
  if (run.status === 'failed') return [`${at}: stopped before it finished.`];
  if (run.status === 'cancelled') return [`${at}: was stopped.`];
  if (run.status !== 'succeeded') return [`${at}: its outcome is unknown.`];
  const found = findingLines(lastStepNotes(run)).map((line) => clipAtWord(line, FINDING_MAX));
  if (found.length === 0 && run.reportMessageId !== null) {
    return [`${at}: finished; its report went to this chat’s agent.`];
  }
  if (found.length === 0) return [`${at}: finished with no findings.`];
  const count = `${found.length} ${found.length === 1 ? 'finding' : 'findings'}`;
  return [`${at}: finished with ${count}:`, ...found];
}

export function previousRunLines(runs: readonly WorkflowRun[]): string[] {
  return runs.flatMap(linesOf);
}

export interface PreviousRunsAsk {
  db: Queryable;
  workspaceId: string;
  turnRunId: string;
  turn: TurnWorkflowRun;
}

export async function previousRunsFor(ask: PreviousRunsAsk): Promise<string[]> {
  const { db, turn } = ask;
  if (turn.run.kind !== 'run' || !isScheduled(turn.run.source)) return [];
  const runs = await earlierRunsInChat(db, ask.workspaceId, turn.run, PREVIOUS_RUNS_MAX);
  const lines = previousRunLines(runs);
  if (lines.length === 0) return [];
  await recordObservation(db, ask.turnRunId, {
    source: 'private_data',
    label: `private work data (earlier runs of workflow ${turn.workflow.name})`,
  });
  return lines;
}

export async function cleanLaneRunsToday(
  db: Queryable,
  turn: TurnWorkflowRun,
  now: Date = new Date(),
): Promise<number> {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM workflow_runs w JOIN runs r ON r.id = w.run_id
     WHERE w.workflow_id = $1 AND w.conversation_id = $2 AND w.kind = 'run'
       AND w.status = 'succeeded' AND w.report_message_id IS NULL
       AND r.route ? 'workflowLane' AND w.started_at >= $3`,
    [turn.workflow.id, turn.run.conversationId, dayStart],
  );
  return rows[0]?.count ?? 0;
}
