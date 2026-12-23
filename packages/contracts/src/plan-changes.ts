import type { QueuedMessage } from './crew-messages.ts';

export type QueuedPlanChange = Pick<QueuedMessage, 'content' | 'createdAt'> &
  Partial<
    Pick<QueuedMessage, 'continueRunId' | 'sparkRuleCardId' | 'origin' | 'fromCommand' | 'paused'>
  >;

export const PLAN_CHANGE_QUEUED_NOTE = 'Will ask for this change when the plan is ready';

export function asksForPlanChange(typed: string): boolean {
  const text = typed.trim();
  return text.length > 0 && !text.startsWith('/');
}

export function queuedPlanChange(item: QueuedPlanChange, turnStartedAt: string): boolean {
  if (item.origin || item.sparkRuleCardId || item.continueRunId || item.fromCommand) return false;
  if (!asksForPlanChange(item.content)) return false;
  const queuedAt = Date.parse(item.createdAt);
  const startedAt = Date.parse(turnStartedAt);
  return Number.isFinite(queuedAt) && Number.isFinite(startedAt) && queuedAt >= startedAt;
}
