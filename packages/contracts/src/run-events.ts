import { EventType, type Event as AgUiEvent } from '@ag-ui/core';
import { EventSchema } from '@ag-ui/core/schemas';
import { z } from 'zod';
import { APPROVAL_DECIDED, APPROVAL_REQUESTED } from './approvals.ts';

export { EventType };
export type RunEvent = AgUiEvent;

export interface StoredRunEvent {
  seq: number;
  event: RunEvent;
}

export function parseRunEvent(value: unknown): RunEvent | null {
  const result = EventSchema.safeParse(value);
  return result.success ? (result.data as RunEvent) : null;
}

export const SPARK_METADATA = 'spark';
export const TOOL_NAME_CHARS = 120;

export const STEP_DIFF_PATH_CHARS = 500;

export const stepDiffSchema = z.object({
  path: z.string().max(STEP_DIFF_PATH_CHARS),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  oldText: z.string().nullable().optional(),
  newText: z.string().optional(),
  truncated: z.boolean().optional(),
  withheld: z.boolean().optional(),
});
export type StepDiff = z.infer<typeof stepDiffSchema>;

const stepMarkSchema = z.object({
  toolCallId: z.string().optional(),
  interrupted: z.boolean().optional(),
  waits: z.boolean().optional(),
  textOffset: z.number().int().nonnegative().optional(),
  textBefore: z.string().optional(),
  textHeld: z.number().int().nonnegative().optional(),
  toolKind: z.string().max(40).optional(),
  toolName: z.string().max(TOOL_NAME_CHARS).optional(),
  target: z.string().max(200).optional(),
  diffs: z.array(stepDiffSchema).optional(),
});
export type StepMark = z.infer<typeof stepMarkSchema>;

export function stepMark(event: { metadata?: Record<string, unknown> | undefined }): StepMark {
  const parsed = stepMarkSchema.safeParse(event.metadata?.[SPARK_METADATA]);
  return parsed.success ? parsed.data : {};
}

export const reasoningTextSchema = z.object({ text: z.string() });
export type ReasoningText = z.infer<typeof reasoningTextSchema>;

export function isTerminalRunEvent(event: RunEvent): boolean {
  return event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR;
}

export const TASK_ACTIVITY_TYPES: readonly string[] = [
  'task',
  'plan',
  'link',
  'advice',
  'plan_document',
  'plan_draft',
];

export function isTaskActivity(event: RunEvent): boolean {
  return (
    event.type === EventType.ACTIVITY_SNAPSHOT && TASK_ACTIVITY_TYPES.includes(event.activityType)
  );
}

export function isApprovalEvent(event: RunEvent): boolean {
  return (
    event.type === EventType.CUSTOM &&
    (event.name === APPROVAL_REQUESTED || event.name === APPROVAL_DECIDED)
  );
}
