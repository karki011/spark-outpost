import { z } from 'zod';
import { chatRefSchema } from './chat-ref.ts';
import type { ThreadStatus } from './thread-status.ts';

export const SETTLE_REASON_MAX = 200;

export const threadSettledSchema = z.object({
  at: z.string(),
  by: z.enum(['user', 'agent']),
  reason: z.string().nullable(),
  approvalId: z.uuid().nullable(),
});
export type ThreadSettled = z.infer<typeof threadSettledSchema>;

export const settleThreadActionSchema = z.object({
  action: z.literal('settle_thread'),
  parent: chatRefSchema,
  thread: chatRefSchema,
  reason: z.string().trim().min(1).max(SETTLE_REASON_MAX),
});
export type SettleThreadAction = z.infer<typeof settleThreadActionSchema>;

export const AGENT_SETTLES: readonly ThreadStatus[] = ['ready_for_review', 'done'];

export const SETTLE_LABEL = 'Settle';
export const REOPEN_LABEL = 'Reopen';

const STOPS: Partial<Record<ThreadStatus, string>> = {
  working: 'Stops its turn, then marks it done.',
  needs_you: 'Stops its turn if one is waiting for you, then marks it done.',
};

export function settleStopsTurn(status: ThreadStatus): boolean {
  return STOPS[status] !== undefined;
}

export function settleHint(
  status: ThreadStatus,
  pullRequest: { number: number; state: string } | null,
): string {
  const stops = STOPS[status] ?? 'Marks it done.';
  const kept =
    pullRequest?.state === 'open'
      ? `Its branch and PR #${pullRequest.number} stay as they are.`
      : 'Its branch stays as it is.';
  return `${stops} It sends no more reports. ${kept}`;
}

export function settledByAgentLine(thread: string, reason: string): string {
  return `Settled by this chat’s agent · ${thread} · ${reason}`;
}
