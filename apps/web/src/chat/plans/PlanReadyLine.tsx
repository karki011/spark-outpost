import './plan-phase.css';
import { useContext, useId } from 'react';
import { PLAN_PHASE_WORDS, planCardTitle, type Approval } from '@spark-outpost/contracts';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { Button } from '../../ui/Button.tsx';
import { usePhone } from '../../ui/breakpoints.ts';
import { WarnIcon } from '../../ui/icons.tsx';
import { useArrivalFocus } from '../approvals/use-arrival-focus.ts';
import { PlanCardsContext } from './CardPlan.tsx';
import { cardIsPlanLine, reviewTarget } from './plan-card.ts';
import { PlanReviewContext } from './plan-review.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

export function usePlanReview(approval: Approval): (() => void) | null {
  const openPlan = useContext(OpenPlanContext);
  const cards = useContext(PlanCardsContext);
  const { remote } = useContext(PlanReviewContext);
  const phone = usePhone();
  const plan = approval.payload.plan;
  if (!plan || !openPlan) return null;
  if (!cardIsPlanLine({ canOpenPlan: true, phone, remote })) return null;
  return () => openPlan(reviewTarget(approval.id, cards), plan);
}

interface PlanReadyLineProps {
  approval: Approval;
  onReview: () => void;
}

export function PlanReadyLine({ approval, onReview }: PlanReadyLineProps) {
  const headingId = useId();
  const review = useArrivalFocus<HTMLButtonElement>();
  const title = planCardTitle(approval.payload.plan ?? '');
  return (
    <div
      className="appr plan-ready-line"
      role="group"
      aria-labelledby={headingId}
      id={approvalAnchor(approval.id)}
    >
      <span className="ic" aria-hidden="true">
        <WarnIcon />
      </span>
      <p id={headingId}>
        <b>{PLAN_PHASE_WORDS.ready}</b>
        {title ? ` · ${title}` : ''}
      </p>
      <Button ref={review} tone="soft" small onClick={onReview}>
        Review
      </Button>
    </div>
  );
}
