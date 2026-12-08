import './plan-phase.css';
import { useContext } from 'react';
import { Button } from '../../ui/Button.tsx';
import { usePhone } from '../../ui/breakpoints.ts';
import { showCurrentPlan } from '../../tasks/plan-shown.ts';
import { FileIcon } from '../../ui/icons.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import { cardPointsToPlan, planPointerText } from './plan-card.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

export function CardPlan({ plan }: { plan: string }) {
  const openPlan = useContext(OpenPlanContext);
  const phone = usePhone();
  const points = cardPointsToPlan({ plan, canOpenPlan: openPlan !== null, phone });
  if (!points || !openPlan) {
    return (
      <div className="appr-plan" role="region" tabIndex={0} aria-label="Proposed plan">
        <Markdown text={plan} html={false} />
      </div>
    );
  }
  const text = planPointerText(plan);
  const openCurrent = () => {
    showCurrentPlan();
    openPlan();
  };
  return (
    <div className="appr-plan-pointer">
      <p>
        <b>{text.title}</b> · {text.rest}
      </p>
      <Button tone="line" small onClick={openCurrent}>
        <FileIcon />
        Open plan
      </Button>
    </div>
  );
}
