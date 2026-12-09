import { createContext } from 'react';
import type { Approval, PlanPhase } from '@spark-outpost/contracts';

export interface PlanReview {
  phase: PlanPhase | null;
  approvals: readonly Approval[];
  remote: boolean;
  panelTaken: boolean;
  turnStartedAt?: string | null;
  revisedTurns?: ReadonlySet<string>;
}

export const NO_PLAN_REVIEW: PlanReview = {
  phase: null,
  approvals: [],
  remote: false,
  panelTaken: false,
};

export const PlanReviewContext = createContext<PlanReview>(NO_PLAN_REVIEW);
