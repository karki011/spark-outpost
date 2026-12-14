import { Firefly } from '../../brand/ActivityMark.tsx';
import type { BackgroundTaskState } from '@spark-outpost/contracts';
import { CheckIcon, StrokeIcon, XIcon } from '../../ui/icons.tsx';
import { STATE_WORDS } from './task-view.ts';

const STOPPED_PATH = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9.5h5v5h-5z';

function StateIcon({ state }: { state: BackgroundTaskState }) {
  if (state === 'running') return <Firefly />;
  if (state === 'completed') return <CheckIcon />;
  if (state === 'failed') return <XIcon />;
  return <StrokeIcon path={STOPPED_PATH} />;
}

export function TaskStatus({ state }: { state: BackgroundTaskState }) {
  return (
    <span className={`bgt-status ${state}`}>
      <StateIcon state={state} />
      {STATE_WORDS[state]}
    </span>
  );
}
