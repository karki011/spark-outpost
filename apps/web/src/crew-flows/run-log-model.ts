import {
  shownChatTitle,
  SPARK_JOB_WORKFLOW_ID,
  workflowRunStatusSchema,
  workflowRunSourceSchema,
  workflowRunKindSchema,
  type WorkflowRunKind,
  type WorkflowRun,
  type WorkflowRunLog,
  type WorkflowRunStatus,
} from '@spark-outpost/contracts';
import type { PickerChoice } from '../ui/ChoicePicker.tsx';
import { RUN_WORDS, runElapsed, runWhen, SOURCE_WORDS } from './run-model.ts';
import type { SparkName } from './workflow-model.ts';

export const ALL = 'all';

export type RunLogRow = WorkflowRunLog['rows'][number];

export interface RunLogWords {
  name: string;
  startedBy: string;
  where: string;
  when: string;
  took: string;
}

function whereWords(run: WorkflowRun, chatTitle: string | null): string {
  if (run.kind === 'review') return run.pull ?? 'Pull request review';
  if (run.kind === 'test') return 'Test workspace';
  const chat =
    chatTitle !== null
      ? shownChatTitle(chatTitle)
      : run.conversationId === null
        ? 'Chat deleted'
        : 'Hidden chat';
  return run.pull ? `${chat} · ${run.pull}` : chat;
}

export function runLogWords(
  { run, chatTitle, projectName, branch }: RunLogRow,
  now: number,
): RunLogWords {
  const job = run.workflowId === SPARK_JOB_WORKFLOW_ID;
  return {
    name: job ? `${run.workflowName} (Spark job)` : run.workflowName,
    startedBy: SOURCE_WORDS[run.source],
    where: [projectName, branch, whereWords(run, chatTitle)].filter(Boolean).join(' · '),
    when: runWhen(run),
    took: runElapsed(run, now),
  };
}

export function workflowChoices(workflows: readonly SparkName[]): PickerChoice[] {
  return [
    { id: ALL, label: 'All workflows' },
    ...workflows.map(({ id, name }) => ({ id, label: name })),
    { id: SPARK_JOB_WORKFLOW_ID, label: 'Spark jobs' },
  ];
}

export const STATE_CHOICES: readonly PickerChoice[] = [
  { id: ALL, label: 'Any state' },
  ...workflowRunStatusSchema.options.map((status) => ({ id: status, label: RUN_WORDS[status] })),
];

export function chosenStatus(choice: string): WorkflowRunStatus | null {
  const parsed = workflowRunStatusSchema.safeParse(choice);
  return parsed.success ? parsed.data : null;
}

export const KIND_WORDS: Record<WorkflowRunKind, string> = {
  run: 'Runs & jobs',
  test: 'Test run',
  review: 'PR review',
};
export const KIND_CHOICES = [
  { id: ALL, label: 'All types' },
  ...workflowRunKindSchema.options.map((id) => ({ id, label: KIND_WORDS[id] })),
];
export const SOURCE_CHOICES = [
  { id: ALL, label: 'Any source' },
  ...workflowRunSourceSchema.options.map((id) => ({ id, label: SOURCE_WORDS[id] })),
];

export function runMetadata(run: WorkflowRun) {
  const {
    id,
    workflowId,
    kind,
    source,
    status,
    conversationId,
    runId,
    startedAt,
    finishedAt,
    spend,
    steps,
  } = run;
  return {
    id,
    workflowId,
    kind,
    source,
    status,
    conversationId,
    runId,
    startedAt,
    finishedAt,
    spend,
    steps: steps.map(
      ({ stepId, sparkId, state, runId, startedAt, finishedAt, dependsOn, outcome }) => ({
        stepId,
        sparkId,
        state,
        runId,
        startedAt,
        finishedAt,
        dependsOn,
        outcome,
      }),
    ),
  };
}
