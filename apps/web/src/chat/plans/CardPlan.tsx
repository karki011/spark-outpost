import './plan-phase.css';
import { createContext, useContext } from 'react';
import { Button } from '../../ui/Button.tsx';
import { usePhone } from '../../ui/breakpoints.ts';
import { FileIcon } from '../../ui/icons.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import { cardPointsToPlan, planPointerText } from './plan-card.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

export const PlanCardsContext = createContext<readonly string[]>([]);

interface CardPlanProps {
  plan: string;
  approvalId: string;
}

export function CardPlan({ plan, approvalId }: CardPlanProps) {
  const inTab = useContext(PlanCardsContext).includes(approvalId);
  const openPlan = useContext(OpenPlanContext);
  const phone = usePhone();
  const points = cardPointsToPlan({ plan, canOpenPlan: inTab && openPlan !== null, phone });
  if (!points || !openPlan) {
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
      <Button tone="line" small onClick={openPlan}>
        <FileIcon />
        Open plan
      </Button>
    </div>
  );
}
