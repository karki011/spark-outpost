import {
  isLongPlan,
  planCardTitle,
  planLineCount,
  type ConversationDetail,
} from '@spark-outpost/contracts';

type PlanningFacts = Pick<ConversationDetail, 'conversation' | 'plans'>;

export function planningShown(detail: PlanningFacts, runId: string): boolean {
  if (detail.plans?.planned?.includes(runId)) return true;
  const { planPhase, latestRun } = detail.conversation;
  return Boolean(planPhase) && latestRun?.id === runId;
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
