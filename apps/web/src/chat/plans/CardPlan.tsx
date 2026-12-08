import './plan-phase.css';
import { createContext, useContext } from 'react';
import type { PlanOnCard } from '@spark-outpost/contracts';
import { Button } from '../../ui/Button.tsx';
import { usePhone } from '../../ui/breakpoints.ts';
import { FileIcon } from '../../ui/icons.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import { cardPointsToPlan, planPointerText } from './plan-card.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

export const PlanCardsContext = createContext<readonly PlanOnCard[]>([]);

interface CardPlanProps {
  plan: string;
  approvalId: string;
}

export function CardPlan({ plan, approvalId }: CardPlanProps) {
  const shown = useContext(PlanCardsContext).find((card) => card.approvalId === approvalId);
  const openPlan = useContext(OpenPlanContext);
  const phone = usePhone();
  const points = cardPointsToPlan({
    plan,
    canOpenPlan: shown !== undefined && openPlan !== null,
    phone,
  });
  if (!points || !openPlan || !shown) {
    return (
      <div className="appr-plan" role="region" tabIndex={0} aria-label="Proposed plan">
        <Markdown text={plan} html={false} />
      </div>
    );
  }
  const text = planPointerText(plan);
  return (
    <div className="appr-plan-pointer">
      <p>
        <b>{text.title}</b> · {text.rest}
      </p>
      <Button tone="line" small onClick={() => openPlan(shown.documentId, plan)}>
        <FileIcon />
        Open plan
      </Button>
    </div>
  );
}
