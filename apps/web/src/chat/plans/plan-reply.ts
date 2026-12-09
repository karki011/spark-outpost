import type { Approval } from '@spark-outpost/contracts';
import { answerChoices } from '../approvals/answer-choices.ts';
import { isAllow } from '../approvals/approval-outcome.ts';

export const PLAN_REPLY_PLACEHOLDER = 'Ask for changes to the plan';
export const PLAN_REPLY_HINT = 'Or type what to change in the message box.';

export interface PlanReply {
  approval: Approval;
  optionId: string;
}

interface WaitingFacts {
  firstWaitingId: string | null;
  approvals: readonly Approval[];
  answersHere: (approval: Approval) => boolean;
}

export function planAwaitingReply({
  firstWaitingId,
  approvals,
  answersHere,
}: WaitingFacts): PlanReply | null {
  if (firstWaitingId === null) return null;
  const approval = approvals.find((candidate) => candidate.id === firstWaitingId);
  if (!approval || approval.status !== 'pending' || !approval.payload.plan) return null;
  if (!answersHere(approval)) return null;
  const keepPlanning = answerChoices(approval).deny;
  if (!keepPlanning || isAllow(keepPlanning)) return null;
  return { approval, optionId: keepPlanning.optionId };
}

export function asksForChanges(typed: string): boolean {
  const text = typed.trim();
  return text.length > 0 && !text.startsWith('/');
}

export const planReplyKey = (approvalId: string) => ['plan-reply', approvalId] as const;
