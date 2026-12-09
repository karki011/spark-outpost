import {
  isLongPlan,
  planCardTitle,
  planLineCount,
  type ConversationDetail,
  type PlanOnCard,
  type PlanPhase,
  type TaskOverview,
} from '@spark-outpost/contracts';

type PlanningFacts = Pick<ConversationDetail, 'conversation' | 'plans'>;

type PlanningLineState = 'live' | 'past';

export function planningLine(detail: PlanningFacts, runId: string): PlanningLineState | null {
  const { planPhase, latestRun } = detail.conversation;
  if (planPhase && latestRun?.id === runId) return 'live';
  if (detail.plans?.inPlanMode?.includes(runId)) return 'live';
  return detail.plans?.planned?.includes(runId) ? 'past' : null;
}

export interface CardPlanFacts {
  plan: string;
  canOpenPlan: boolean;
  phone: boolean;
}

export function cardPointsToPlan({ plan, canOpenPlan, phone }: CardPlanFacts): boolean {
  return canOpenPlan && !phone && isLongPlan(plan);
}

export function planPointerText(plan: string): { title: string; rest: string } {
  const lines = planLineCount(plan);
  return {
    title: planCardTitle(plan) ?? 'The plan',
    rest: `${lines} lines. Read it in the Plan tab.`,
  };
}

export function planTabShows(
  task: Pick<TaskOverview, 'hasPlan'> | null,
  phase: PlanPhase | null,
): boolean {
  return task !== null && (task.hasPlan === true || phase !== null);
}

export interface PlanLineFacts {
  canOpenPlan: boolean;
  phone: boolean;
  remote: boolean;
}

export function cardIsPlanLine({ canOpenPlan, phone, remote }: PlanLineFacts): boolean {
  return canOpenPlan && !phone && !remote;
}

export function reviewTarget(approvalId: string, cards: readonly PlanOnCard[]): string {
  return cards.find((card) => card.approvalId === approvalId)?.documentId ?? approvalId;
}
