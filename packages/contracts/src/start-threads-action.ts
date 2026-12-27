import { delegationRouteSchema } from './delegation-tiers.ts';
import { z } from 'zod';
import { chatRefSchema } from './chat-ref.ts';
import { involvementLevelSchema } from './involvement-levels.ts';
import { providerIdSchema } from './provider-ids.ts';
import type { SettleThreadAction } from './thread-settle.ts';

export const THREAD_TITLE_MAX = 100;
export const THREAD_TASK_MAX = 20_000;
export const THREADS_STARTED_ACTIVITY = 'threads_started';

const choice = z.string().min(1).max(200);

export const plannedThreadSchema = z.object({
  routing: delegationRouteSchema.optional(),
  conversationId: z.uuid(),
  title: z.string().min(1).max(THREAD_TITLE_MAX),
  task: z.string().min(1).max(THREAD_TASK_MAX),
  project: z.object({ id: z.uuid(), name: z.string() }),
  provider: providerIdSchema,
  agentName: z.string().max(200),
  model: choice.nullable(),
  effort: choice.nullable(),
  agentMode: choice.nullable(),
  level: involvementLevelSchema.nullable(),
  sameAsParent: z.boolean(),
  stackedOn: z.uuid().nullable(),
  startsAfter: z.array(z.uuid()),
  suggestion: z.uuid().optional(),
});
export type PlannedThread = z.infer<typeof plannedThreadSchema>;

export const startThreadsActionSchema = z.object({
  action: z.literal('start_threads'),
  leadProvider: providerIdSchema.optional(),
  parent: chatRefSchema,
  pieces: z.array(plannedThreadSchema).min(1),
});
export type StartThreadsAction = z.infer<typeof startThreadsActionSchema>;

export const stopThreadActionSchema = z.object({
  action: z.literal('stop_thread'),
  parent: chatRefSchema,
  thread: chatRefSchema,
});
export type StopThreadAction = z.infer<typeof stopThreadActionSchema>;

export const threadEditSchema = z.object({
  id: z.uuid(),
  model: choice.nullable().optional(),
  effort: choice.nullable().optional(),
});
export type ThreadEdit = z.infer<typeof threadEditSchema>;

export const threadsStartedActivitySchema = z.object({
  threads: z.array(chatRefSchema.extend({ held: z.boolean() })),
  notStarted: z.array(z.object({ title: z.string(), reason: z.string() })),
});
export type ThreadsStartedActivity = z.infer<typeof threadsStartedActivitySchema>;

export const threadActionLabels = {
  start_threads: {
    question: 'Start these threads?',
    confirm: 'Start',
    doing: 'Starting the threads…',
  },
  stop_thread: {
    question: 'Stop this thread?',
    confirm: 'Stop',
    doing: 'Stopping…',
  },
  settle_thread: {
    question: 'Settle this thread?',
    confirm: 'Settle',
    doing: 'Settling…',
  },
};

function countNoun(count: number): string {
  return `${count} ${count === 1 ? 'thread' : 'threads'}`;
}

type ThreadAction = StartThreadsAction | StopThreadAction | SettleThreadAction;

export function isThreadAction<T extends { action: string }>(
  action: T,
): action is Extract<T, { action: ThreadAction['action'] }> {
  return Object.hasOwn(threadActionLabels, action.action);
}

export function threadActionQuestion(action: ThreadAction): string {
  if (action.action === 'settle_thread') return `Settle “${action.thread.title}”?`;
  if (action.action === 'stop_thread') return `Stop “${action.thread.title}”?`;
  return `Start ${countNoun(action.pieces.length)}?`;
}

export function applyThreadEdits(
  action: StartThreadsAction,
  edits: readonly ThreadEdit[],
): StartThreadsAction {
  const byId = new Map(edits.map((edit) => [edit.id, edit]));
  return {
    ...action,
    pieces: action.pieces.map((piece) => {
      const edit = byId.get(piece.conversationId);
      if (!edit) return piece;
      return {
        ...piece,
        ...(edit.model === undefined
          ? {}
          : {
              model: edit.model,
              ...(piece.routing
                ? {
                    routing: {
                      ...piece.routing,
                      automatic: false,
                      reason: 'Model changed on the thread plan.',
                    },
                  }
                : {}),
            }),
        ...(edit.effort === undefined ? {} : { effort: edit.effort }),
        sameAsParent: false,
      };
    }),
  };
}

export function threadPlacement(piece: PlannedThread, pieces: readonly PlannedThread[]): string {
  const number = (id: string) => pieces.findIndex((other) => other.conversationId === id) + 1;
  if (piece.stackedOn) return `Stacked on ${number(piece.stackedOn)}`;
  if (piece.startsAfter.length === 0) return 'New branch';
  return `Starts after ${piece.startsAfter.map(number).join(', ')}`;
}

export function threadActionAuditFacts(action: ThreadAction) {
  if (action.action === 'settle_thread') {
    return { action: action.action, parent: action.parent, thread: action.thread };
  }
  if (action.action === 'stop_thread') return action;
  return {
    action: action.action,
    parent: action.parent,
    pieces: action.pieces.map((piece) => ({
      conversationId: piece.conversationId,
      title: piece.title,
      project: piece.project.name,
      provider: piece.provider,
      model: piece.model,
      effort: piece.effort,
      agentMode: piece.agentMode,
      level: piece.level,
      stackedOn: piece.stackedOn,
      startsAfter: piece.startsAfter,
    })),
  };
}
