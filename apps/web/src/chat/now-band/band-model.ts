import type { WorkflowRun } from '@spark-outpost/contracts';
import { STARTING } from '../turn/turn-mood.ts';

export type BandKind = 'turn' | 'round' | 'spark' | 'workflow' | 'task';

export type StopTarget =
  | { kind: 'turn' }
  | { kind: 'run'; runId: string }
  | { kind: 'workflow'; workflowRunId: string }
  | { kind: 'task'; runId: string; taskId: string };

export interface BandStop {
  label: string;
  esc: boolean;
  target: StopTarget;
}

export interface BandRow {
  kind: BandKind;
  id: string;
  label: string;
  detail: string | null;
  since: number | null;
  quietSince: number | null;
  stop: BandStop | null;
  owner?: string;
}

export interface TurnFact {
  runId: string;
  doing: string | null;
  since: number | null;
  quietSince: number | null;
  stepped?: boolean;
  waitingOn?: { title: string | null } | undefined;
}

export interface RoundFact {
  runId: string;
  title: string;
  doing: string | null;
  since: number | null;
  quietSince: number | null;
}

export interface SparkFact {
  runId: string;
  owner: string;
  name: string;
  doing: string | null;
}

export interface WorkflowFact {
  turnRunId: string;
  workflowRunId: string;
  name: string;
  step: string | null;
  run?: WorkflowRun;
}

export interface TaskFact {
  runId: string;
  owner: string;
  taskId: string;
  title: string;
  canStop: boolean;
  since: number | null;
}

export interface BandInput {
  turn: TurnFact | null;
  rounds: readonly RoundFact[];
  sparks: readonly SparkFact[];
  workflows: readonly WorkflowFact[];
  tasks: readonly TaskFact[];
}

export const STOP_TURN_LABEL = 'Stop turn';
export const STOP_ROUND_LABEL = 'Stop round';
export const STOP_WORKFLOW_LABEL = 'Stop workflow';
export const STOP_TASK_LABEL = 'Stop';

export const WAITING_LABEL = 'Waiting for you';

function turnDetail(turn: TurnFact): string | null {
  if (turn.waitingOn) return turn.waitingOn.title;
  return turn.doing ?? (turn.stepped ? null : STARTING);
}

function turnRow(turn: TurnFact): BandRow {
  return {
    kind: 'turn',
    id: `turn:${turn.runId}`,
    label: turn.waitingOn ? WAITING_LABEL : 'Turn',
    detail: turnDetail(turn),
    since: turn.since,
    quietSince: turn.waitingOn ? null : turn.quietSince,
    stop: { label: STOP_TURN_LABEL, esc: true, target: { kind: 'turn' } },
  };
}

function roundRow(round: RoundFact): BandRow {
  return {
    kind: 'round',
    id: `round:${round.runId}`,
    label: round.title,
    detail: round.doing,
    since: round.since,
    quietSince: round.quietSince,
    stop: { label: STOP_ROUND_LABEL, esc: false, target: { kind: 'run', runId: round.runId } },
  };
}

function sparkRow(spark: SparkFact): BandRow {
  return {
    kind: 'spark',
    id: `spark:${spark.runId}`,
    label: spark.name,
    detail: spark.doing,
    since: null,
    quietSince: null,
    stop: { label: `Stop ${spark.name}`, esc: false, target: { kind: 'run', runId: spark.runId } },
    owner: spark.owner,
  };
}

function workflowRow(workflow: WorkflowFact): BandRow {
  return {
    kind: 'workflow',
    id: `workflow:${workflow.workflowRunId}`,
    label: workflow.name,
    detail: workflow.step,
    since: null,
    quietSince: null,
    stop: {
      label: STOP_WORKFLOW_LABEL,
      esc: false,
      target: { kind: 'workflow', workflowRunId: workflow.workflowRunId },
    },
    owner: workflow.turnRunId,
  };
}

function taskRow(task: TaskFact): BandRow {
  return {
    kind: 'task',
    id: `task:${task.runId}:${task.taskId}`,
    label: task.title,
    detail: null,
    since: task.since,
    quietSince: null,
    stop: task.canStop
      ? {
          label: STOP_TASK_LABEL,
          esc: false,
          target: { kind: 'task', runId: task.runId, taskId: task.taskId },
        }
      : null,
  };
}

export function outOfThread(input: BandInput, inThread: readonly string[]): BandInput {
  const away = (runId: string) => !inThread.includes(runId);
  return {
    turn: input.turn && away(input.turn.runId) ? input.turn : null,
    rounds: input.rounds.filter((round) => away(round.runId)),
    sparks: input.sparks.filter((spark) => away(spark.owner)),
    workflows: input.workflows,
    tasks: input.tasks.filter((task) => away(task.owner)),
  };
}

export function bandRows(input: BandInput): BandRow[] {
  return [
    ...(input.turn ? [turnRow(input.turn)] : []),
    ...input.rounds.map(roundRow),
    ...input.sparks.map(sparkRow),
    ...input.workflows.map(workflowRow),
    ...input.tasks.map(taskRow),
  ];
}

const HEADLINE_ORDER: readonly BandKind[] = ['spark', 'round', 'turn', 'workflow', 'task'];

export function headlineRow(rows: readonly BandRow[]): BandRow | null {
  for (const kind of HEADLINE_ORDER) {
    const found = rows.findLast((row) => row.kind === kind);
    if (found) return found;
  }
  return null;
}

export function rowText(row: BandRow): string {
  return row.detail ? `${row.label} · ${row.detail}` : row.label;
}

export function headlineText(rows: readonly BandRow[]): string {
  const head = headlineRow(rows);
  if (!head) return '';
  const workflow =
    head.kind === 'spark'
      ? rows.find((row) => row.kind === 'workflow' && row.owner === head.owner)
      : undefined;
  return workflow ? `${rowText(head)} · ${workflow.label}` : rowText(head);
}

export function collapsedStop(rows: readonly BandRow[]): BandStop | null {
  const turn = rows.find((row) => row.kind === 'turn');
  if (turn) return turn.stop;
  return rows.length === 1 ? (rows[0]!.stop ?? null) : null;
}

export function countText(count: number): string {
  return `${count} running`;
}

export const QUIET_ALOUD = 'No output for over a minute.';

export function announcement(rows: readonly BandRow[], quiet = false): string {
  if (rows.length === 0) return '';
  const head = headlineText(rows);
  const said = rows.length === 1 ? head : `${countText(rows.length)}. ${head}`;
  return quiet ? `${said}. ${QUIET_ALOUD}` : said;
}

export function stopKey(target: StopTarget): string {
  if (target.kind === 'turn') return 'turn';
  if (target.kind === 'run') return `run:${target.runId}`;
  if (target.kind === 'workflow') return `workflow:${target.workflowRunId}`;
  return `task:${target.runId}:${target.taskId}`;
}
