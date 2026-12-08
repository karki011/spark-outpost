import './plan-phase.css';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { FileIcon } from '../../ui/icons.tsx';
import { planningLine } from './plan-card.ts';

interface PlanningLineProps {
  detail: ConversationDetail;
  runId: string;
}

export function PlanningLine({ detail, runId }: PlanningLineProps) {
  const state = planningLine(detail, runId);
  if (!state) return null;
  return (
    <div className="planning-line">
      <FileIcon />
      {state === 'live' ? (
        <span>
          <b>Planning started.</b> The agent reads code and writes a plan. No files change until you
          approve it.
        </span>
      ) : (
        <span>
          <b>Planned first.</b> The agent wrote a plan in this turn.
        </span>
      )}
    </div>
  );
}
