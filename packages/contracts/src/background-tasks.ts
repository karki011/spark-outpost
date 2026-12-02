import { z } from 'zod';
import { EventType, type RunEvent } from './run-events.ts';

export const BACKGROUND_TASK = 'spark.background_task';
export const BACKGROUND_TITLE_MAX = 300;
export const BACKGROUND_COMMAND_MAX = 2000;
export const BACKGROUND_SUMMARY_MAX = 1000;
export const BACKGROUND_TAIL_LINES = 5;
export const BACKGROUND_POLL_MS = 10_000;
export const BACKGROUND_QUIET_MS = 3 * 60_000;

export const backgroundTaskStateSchema = z.enum(['running', 'completed', 'failed', 'stopped']);
export type BackgroundTaskState = z.infer<typeof backgroundTaskStateSchema>;

export const backgroundTaskSchema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().max(BACKGROUND_TITLE_MAX),
  command: z.string().max(BACKGROUND_COMMAND_MAX).optional(),
  toolCallId: z.string().max(200).optional(),
  state: backgroundTaskStateSchema,
  canStop: z.boolean(),
  hasOutput: z.boolean(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  summary: z.string().max(BACKGROUND_SUMMARY_MAX).optional(),
  exitCode: z.number().int().optional(),
});
export type BackgroundTask = z.infer<typeof backgroundTaskSchema>;

export const outputSummarySchema = z.object({
  text: z.string(),
  done: z.number().int().nonnegative().optional(),
  total: z.number().int().positive().optional(),
});
export type OutputSummary = z.infer<typeof outputSummarySchema>;

export const backgroundOutputSchema = z.object({
  lines: z.array(z.string()),
  bytes: z.number().int().nonnegative(),
  quietMs: z.number().int().nonnegative().nullable(),
  summary: outputSummarySchema.nullable(),
});
export type BackgroundOutput = z.infer<typeof backgroundOutputSchema>;

const EXIT_CODE = /exit code (-?\d+)/i;

export function exitCodeOf(summary: string | undefined): number | undefined {
  const found = summary ? EXIT_CODE.exec(summary) : null;
  return found ? Number(found[1]) : undefined;
}

function upsert(tasks: readonly BackgroundTask[], task: BackgroundTask): BackgroundTask[] {
  const at = tasks.findIndex((entry) => entry.id === task.id);
  if (at < 0) return [...tasks, task];
  return tasks.map((entry, index) => (index === at ? task : entry));
}

function endedOpen(tasks: readonly BackgroundTask[], at: number | undefined): BackgroundTask[] {
  return tasks.map((task) =>
    task.state === 'running'
      ? { ...task, state: 'stopped', canStop: false, ...(at ? { endedAt: at } : {}) }
      : task,
  );
}

export function applyBackgroundTaskEvent(
  tasks: readonly BackgroundTask[],
  event: RunEvent,
): readonly BackgroundTask[] {
  switch (event.type) {
    case EventType.CUSTOM: {
      if (event.name !== BACKGROUND_TASK) return tasks;
      const task = backgroundTaskSchema.safeParse(event.value);
      return task.success ? upsert(tasks, task.data) : tasks;
    }
    case EventType.RUN_FINISHED:
    case EventType.RUN_ERROR:
      return tasks.some((task) => task.state === 'running')
        ? endedOpen(tasks, event.timestamp)
        : tasks;
    default:
      return tasks;
  }
}
