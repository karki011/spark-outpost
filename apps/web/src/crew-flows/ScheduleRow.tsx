import { useId, useMemo } from 'react';
import { SCHEDULE_MESSAGE_MAX, type ScheduleMissed } from '@spark-outpost/contracts';
import { hourCycle } from '../desktop/hour-cycle.ts';
import { Segmented } from '../ui/Segmented.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { editSchedule, estimateLine, nextRunLines } from './schedule-model.ts';
import { ScheduleTiming } from './ScheduleTiming.tsx';
import { problemOf, toSchedule, type DraftProblem, type ScheduleDraft } from './workflow-draft.ts';
import { hostWords } from '../desktop/host-words.ts';
import { StartRow } from './StartRow.tsx';

const MISSED: { id: ScheduleMissed; label: string }[] = [
  { id: 'run_once', label: 'Run once when back' },
  { id: 'skip', label: 'Skip' },
];

interface ScheduleRowProps {
  schedule: ScheduleDraft;
  problems: readonly DraftProblem[];
  lastRunCostUsd: number | null;
  onChange: (schedule: ScheduleDraft) => void;
}

export function ScheduleRow({ schedule, problems, lastRunCostUsd, onChange }: ScheduleRowProps) {
  const ids = useId();
  const missedLabel = `If the ${hostWords().computer} was asleep or Spark was closed`;
  const minute = useMinuteClock();
  const cycle = hourCycle();
  const edit = (patch: Partial<ScheduleDraft>) =>
    onChange(editSchedule(schedule, patch, new Date()));
  const timing = useMemo(() => toSchedule(schedule), [schedule]);
  const everyProblem = problemOf(problems, 'every');
  const hoursProblem = problemOf(problems, 'hours');
  const valid = everyProblem === null && hoursProblem === null;
  const nextLines = useMemo(
    () => (valid ? nextRunLines(timing, new Date(minute), cycle) : []),
    [valid, timing, minute, cycle],
  );
  const estimate = valid ? estimateLine(timing, lastRunCostUsd) : '';
  const state = schedule.enabled
    ? `On${nextLines[0] ? ` · next run ${nextLines[0]}` : ''}`
    : 'Off · nothing starts on its own';

  return (
    <StartRow
      label="On a schedule"
      switchLabel="Run on a schedule"
      hint={state}
      checked={schedule.enabled}
      keepOpen={everyProblem !== null || hoursProblem !== null}
      onChange={(enabled) => edit({ enabled })}
    >
      <ScheduleTiming
        schedule={schedule}
        everyProblem={everyProblem}
        hoursProblem={hoursProblem}
        onEdit={edit}
      />

      <div className="wf-sched-pair">
        <div className="wf-sched-field">
          <label htmlFor={`${ids}-message`}>What to tell the workflow</label>
          <textarea
            id={`${ids}-message`}
            className="inp wf-sched-message"
            rows={2}
            maxLength={SCHEDULE_MESSAGE_MAX}
            value={schedule.message}
            placeholder="Review everything merged since the last run."
            onChange={(event) => edit({ message: event.target.value })}
          />
        </div>
        <div className="wf-sched-field">
          <span id={`${ids}-missed`}>{missedLabel}</span>
          <Segmented
            ariaLabel={missedLabel}
            options={MISSED}
            value={schedule.missed}
            onChange={(missed) => edit({ missed: missed as ScheduleMissed })}
          />
        </div>
      </div>

      <div className="wf-sched-field">
        <span id={`${ids}-next`}>Next runs</span>
        <ol className="wf-sched-next" aria-labelledby={`${ids}-next`}>
          {nextLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        {estimate && <p className="wf-hint">{estimate}</p>}
        <p className="wf-hint">Nothing caps a schedule. This is an estimate, not a limit.</p>
      </div>
    </StartRow>
  );
}
