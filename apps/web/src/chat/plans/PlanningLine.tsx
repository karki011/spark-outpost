import './plan-phase.css';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { FileIcon } from '../../ui/icons.tsx';
import { planningShown } from './plan-card.ts';

interface PlanningLineProps {
  detail: ConversationDetail;
  runId: string;
}

export function PlanningLine({ detail, runId }: PlanningLineProps) {
  if (!planningShown(detail, runId)) return null;
  return (
    <p className="planning-line">
      <FileIcon />
      <span>
        <b>Planning started.</b> The agent reads code and writes a plan. No files change until you
        approve it.
      </span>
    </p>
  );
}
