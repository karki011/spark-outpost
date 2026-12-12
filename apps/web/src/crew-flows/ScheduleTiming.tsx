import './schedule.css';
import { useId } from 'react';
import type { ScheduleUnit } from '@spark-outpost/contracts';
import { Segmented } from '../ui/Segmented.tsx';
import { FieldProblem } from './FieldProblem.tsx';
import { DAY_NAMES, DAY_ORDER, toggleDay, windowed } from './schedule-model.ts';
import type { ScheduleDraft } from './workflow-draft.ts';

const UNITS: { id: ScheduleUnit; label: string }[] = [
  { id: 'minutes', label: 'Minutes' },
  { id: 'hours', label: 'Hours' },
  { id: 'days', label: 'Days' },
  { id: 'weeks', label: 'Weeks' },
];

interface ScheduleTimingProps {
  schedule: ScheduleDraft;
  everyProblem: string | null;
  hoursProblem: string | null;
  onEdit: (patch: Partial<ScheduleDraft>) => void;
}

export function ScheduleTiming({
  schedule,
  everyProblem,
  hoursProblem,
  onEdit,
}: ScheduleTimingProps) {
  const ids = useId();
  return (
    <>
      <div className="wf-sched-line">
        <label htmlFor={`${ids}-every`}>Every</label>
        <input
          id={`${ids}-every`}
          className="inp wf-sched-num"
          inputMode="numeric"
          value={schedule.every}
          aria-invalid={everyProblem !== null || undefined}
          aria-describedby={`${ids}-every-problem`}
          onChange={(event) => onEdit({ every: event.target.value })}
        />
        <Segmented
          ariaLabel="Unit"
          options={UNITS}
          value={schedule.unit}
          onChange={(unit) => onEdit({ unit: unit as ScheduleUnit })}
        />
        {windowed(schedule.unit) ? (
          <span className="wf-sched-line" role="group" aria-label="Only between">
            <span>between</span>
            <input
              className="inp wf-sched-time"
              type="time"
              aria-label="From"
              value={schedule.from}
              onChange={(event) => onEdit({ from: event.target.value || '00:00' })}
            />
            <span>and</span>
            <input
              className="inp wf-sched-time"
              type="time"
              aria-label="Until"
              value={schedule.to ?? ''}
              aria-invalid={hoursProblem !== null || undefined}
              aria-describedby={`${ids}-hours-problem`}
              onChange={(event) => onEdit({ to: event.target.value || null })}
            />
          </span>
        ) : (
          <>
            <label htmlFor={`${ids}-at`}>at</label>
            <input
              id={`${ids}-at`}
              className="inp wf-sched-time"
              type="time"
              value={schedule.from}
              onChange={(event) => onEdit({ from: event.target.value || '00:00' })}
            />
          </>
        )}
      </div>
      <FieldProblem id={`${ids}-every-problem`} text={everyProblem} />
      <FieldProblem id={`${ids}-hours-problem`} text={hoursProblem} />
      {windowed(schedule.unit) && (
        <p className="wf-hint">Leave the second time empty to run until midnight.</p>
      )}

      <div className="wf-sched-field">
        <span id={`${ids}-days`}>Only on</span>
        <div className="wf-sched-days" role="group" aria-labelledby={`${ids}-days`}>
          {DAY_ORDER.map((day) => (
            <button
              key={day}
              type="button"
              className="wf-sched-day"
              aria-pressed={schedule.days.includes(day)}
              aria-label={DAY_NAMES[day]}
              onClick={() => onEdit({ days: toggleDay(schedule.days, day) })}
            >
              {DAY_NAMES[day]!.slice(0, 1)}
            </button>
          ))}
        </div>
        <p className="wf-hint">
          {schedule.days.length === 0
            ? 'No day picked: it runs every day.'
            : 'Runs on the days picked.'}
        </p>
      </div>
    </>
  );
}
