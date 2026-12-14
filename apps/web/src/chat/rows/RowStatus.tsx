import { Firefly } from '../../brand/ActivityMark.tsx';
import { PauseIcon, XIcon } from '../../ui/icons.tsx';

export function ProgressMark() {
  return (
    <span role="img" aria-label="In progress">
      <Firefly />
    </span>
  );
}

export function FailedWord({ word = 'failed' }: { word?: string }) {
  return (
    <span className="trow-word bad">
      <XIcon />
      {word}
    </span>
  );
}

export function StoppedWord() {
  return (
    <span className="trow-word">
      <PauseIcon />
      Stopped
    </span>
  );
}
