import './wf-state.css';
import type { WorkflowStepOutcome, WorkflowStepState } from '@spark-outpost/contracts';
import { CheckIcon, ClockIcon, MinusIcon, ResumeIcon, WarnIcon, XIcon } from '../ui/icons.tsx';

const WORDS: Record<WorkflowStepState, string> = {
  waiting: 'Waiting',
  running: 'Running',
  succeeded: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
};

const OUTCOME_WORDS: Record<Exclude<WorkflowStepOutcome, 'done'>, string> = {
  partial: 'Partial',
  blocked: 'Blocked',
};

type Shown = WorkflowStepState | 'partial' | 'blocked';

export function shownState(
  state: WorkflowStepState,
  outcome: WorkflowStepOutcome | null | undefined,
): Shown {
  if (state !== 'succeeded' || !outcome || outcome === 'done') return state;
  return outcome;
}

function StateIcon({ state }: { state: Shown }) {
  if (state === 'succeeded') return <CheckIcon className="wf-state-ic" />;
  if (state === 'partial') return <WarnIcon />;
  if (state === 'failed' || state === 'blocked') return <XIcon />;
  if (state === 'skipped' || state === 'cancelled') return <MinusIcon />;
  if (state === 'running') return <ResumeIcon />;
  return <ClockIcon />;
}

interface StepStateProps {
  state: WorkflowStepState;
  outcome?: WorkflowStepOutcome | null | undefined;
}

export function StepState({ state, outcome }: StepStateProps) {
  const shown = shownState(state, outcome);
  const word = shown === 'partial' || shown === 'blocked' ? OUTCOME_WORDS[shown] : WORDS[shown];
  return (
    <span className="wf-state" data-state={shown}>
      <StateIcon state={shown} />
      {word}
    </span>
  );
}
