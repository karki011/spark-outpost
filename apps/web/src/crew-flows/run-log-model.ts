import {
  shownChatTitle,
  SPARK_JOB_WORKFLOW_ID,
  workflowRunStatusSchema,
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
  const chat =
    chatTitle !== null
      ? shownChatTitle(chatTitle)
      : run.conversationId === null
        ? 'Chat deleted'
        : 'Hidden chat';
  return run.pull ? `${chat} · ${run.pull}` : chat;
}

export function runLogWords({ run, chatTitle }: RunLogRow, now: number): RunLogWords {
  const job = run.workflowId === SPARK_JOB_WORKFLOW_ID;
  return {
    name: job ? `${run.workflowName} (Spark job)` : run.workflowName,
    startedBy: SOURCE_WORDS[run.source],
    where: whereWords(run, chatTitle),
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
