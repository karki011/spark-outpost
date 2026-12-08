import './plan-phase.css';
import { PLAN_PHASE_WORDS, type PlanPhase } from '@spark-outpost/contracts';
import { FileIcon, WarnIcon } from '../../ui/icons.tsx';

interface PlanPhaseWordProps {
  phase: PlanPhase;
  note?: string;
}

export function PlanPhaseWord({ phase, note }: PlanPhaseWordProps) {
  return (
    <span className="plan-phase" data-phase={phase}>
      {phase === 'ready' ? <WarnIcon /> : <FileIcon />}
      <span>
        {PLAN_PHASE_WORDS[phase]}
        {note ? ` · ${note}` : ''}
      </span>
    </span>
  );
}
