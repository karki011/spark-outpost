import './wf-state.css';
import type {
  WorkflowRunStatus,
  WorkflowStepOutcome,
  WorkflowStepState,
} from '@spark-outpost/contracts';
import { usageWaitLine } from '../chat/wait-label.ts';
import {
  BellIcon,
  CheckIcon,
  ClockIcon,
  InfoIcon,
  MinusIcon,
  ResumeIcon,
  XIcon,
} from '../ui/icons.tsx';
import { NEEDS_YOU, RUN_WORDS } from './run-model.ts';
import { StepState } from './StepState.tsx';

function RunIcon({ status }: { status: WorkflowRunStatus }) {
  if (status === 'succeeded') return <CheckIcon className="wf-state-ic" />;
  if (status === 'failed') return <XIcon />;
  if (status === 'cancelled') return <MinusIcon />;
  if (status === 'outcome_unknown') return <InfoIcon />;
  return <ResumeIcon />;
}

interface RunStateProps {
  status: WorkflowRunStatus;
  usageWaitUntil?: string | undefined;
}

export function RunState({ status, usageWaitUntil }: RunStateProps) {
  if (status === 'running' && usageWaitUntil) {
    return (
      <span className="wf-state" data-state="waiting">
        <ClockIcon />
        {usageWaitLine(usageWaitUntil)}
      </span>
    );
  }
  return (
    <span className="wf-state" data-state={status}>
      <RunIcon status={status} />
      {RUN_WORDS[status]}
    </span>
  );
}

interface RunStepStateProps {
  state: WorkflowStepState;
  outcome?: WorkflowStepOutcome | null | undefined;
  asking: boolean;
}

export function RunStepState({ state, outcome, asking }: RunStepStateProps) {
  if (!asking) return <StepState state={state} outcome={outcome} />;
  return (
    <span className="wf-state" data-state="asking">
      <BellIcon />
      {NEEDS_YOU}
    </span>
  );
}
