import './plan-phase.css';
import { useContext, useId } from 'react';
import type { Approval } from '@spark-outpost/contracts';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { FileIcon } from '../../ui/icons.tsx';
import { keptPlanningText } from './kept-planning.ts';
import { PlanReviewContext } from './plan-review.ts';

export function KeptPlanningLine({ approval }: { approval: Approval }) {
  const headingId = useId();
  const { revisedTurns } = useContext(PlanReviewContext);
  const askedForChanges = revisedTurns?.has(approval.runId) === true;
  return (
    <div
      className="appr plan-ready-line kept-planning-line"
      role="group"
      aria-labelledby={headingId}
      id={approvalAnchor(approval.id)}
    >
      <span className="ic" aria-hidden="true">
        <FileIcon />
      </span>
      <p id={headingId} role="status">
        {keptPlanningText(askedForChanges)}
      </p>
    </div>
  );
}
