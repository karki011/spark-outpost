import { useCallback } from 'react';
import { PLANNING_NO_CHANGES } from '@spark-outpost/contracts';
import { PlanPhaseWord } from '../chat/plans/PlanPhaseWord.tsx';
import { useClockText } from '../ui/use-clock-text.ts';
import { finishedAt, waitingAge, type RowLine as Line } from './row-line.ts';

type TimedKind = Exclude<Line['kind'], 'doing' | 'plan'>;

const PLAN_NOTES = { planning: PLANNING_NO_CHANGES, ready: 'needs you' };

function TimedLine({ kind, time }: { kind: TimedKind; time: number }) {
  const text = useClockText(
    useCallback(
      (now: number) => (kind === 'waiting' ? waitingAge(time, now) : finishedAt(time, now)),
      [kind, time],
    ),
  );
  return (
    <span className="row-line" data-line={kind} aria-hidden="true">
      {text}
    </span>
  );
}

export function RowLine({ line }: { line: Line | null }) {
  if (!line) return null;
  if (line.kind === 'plan') {
    return (
      <span className="row-line" data-line="plan" aria-hidden="true">
        <PlanPhaseWord phase={line.phase} note={PLAN_NOTES[line.phase]} />
      </span>
    );
  }
  if (line.kind === 'doing') {
    return (
      <span className="row-line" data-line="doing" aria-hidden="true">
        {line.text}
      </span>
    );
  }
  return <TimedLine kind={line.kind} time={line.kind === 'waiting' ? line.since : line.at} />;
}
