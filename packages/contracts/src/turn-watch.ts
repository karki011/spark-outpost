import { z } from 'zod';
import { EventType, type RunEvent } from './run-events.ts';

export const TURN_WATCH_ACTIVITY = 'turn_watch';
export const TURN_QUIET_MS = 60_000;

export const turnWatchStateSchema = z.enum(['prompt', 'parked', 'steer']);
export type TurnWatchState = z.infer<typeof turnWatchStateSchema>;

export const turnWatchSchema = z.object({
  state: turnWatchStateSchema,
  since: z.string(),
  lastEventAt: z.string(),
  quiet: z.boolean(),
  agents: z.number().int().nonnegative().optional(),
  tasks: z.number().int().nonnegative().optional(),
  wakesAt: z.number().optional(),
  steers: z.number().int().nonnegative().optional(),
});
export type TurnWatch = z.infer<typeof turnWatchSchema>;

export const quietTurnSchema = turnWatchSchema.extend({
  runId: z.uuid(),
  conversationId: z.uuid(),
  title: z.string(),
});
export type QuietTurn = z.infer<typeof quietTurnSchema>;

export function isTurnWatch(event: RunEvent): boolean {
  return event.type === EventType.ACTIVITY_SNAPSHOT && event.activityType === TURN_WATCH_ACTIVITY;
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function parkedOn(watch: TurnWatch): string {
  const parts = [
    watch.agents ? counted(watch.agents, 'background agent') : null,
    watch.tasks ? counted(watch.tasks, 'background task') : null,
    watch.wakesAt === undefined ? null : 'a scheduled wakeup',
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(' and ') : 'background work';
}

export function turnWatchText(watch: TurnWatch): string {
  if (watch.state === 'steer') {
    return `Waiting for the agent to confirm ${counted(watch.steers ?? 1, 'message')}`;
  }
  if (watch.state === 'prompt') return 'Waiting for the agent to answer its prompt';
  return `Parked on ${parkedOn(watch)}`;
}
