import { INSIGHT_MIN_TURNS, type MemoryImpact } from '@spark-outpost/contracts';
import { plural, shortDate, usd } from './analytics-model.ts';

type Period = NonNullable<MemoryImpact['before']>;

function dates({ from, to }: Period) {
  return from === to
    ? from
    : `${shortDate(from)}${from.slice(0, 4) === to.slice(0, 4) ? '' : ', ' + from.slice(0, 4)} – ${shortDate(to)}, ${to.slice(0, 4)}`;
}

const percent = (value: number) => `${(100 * value).toFixed(1)}%`;
const metrics = [
  ['Corrected turns', 'correctionRate', percent],
  ['Turns in stuck loops', 'loopRate', percent],
  [
    'Average cost',
    'meanUsd',
    (value: number) => (value >= 0.001 && value < 1 ? '$' + value.toFixed(3) : usd(value)),
  ],
  ['Average duration', 'meanDurationMs', (value: number) => `${(value / 1000).toFixed(1)} s`],
  [
    'Average context',
    'meanContext',
    (value: number) => `${Math.round(value).toLocaleString()} tokens`,
  ],
] as const;

function change(a: number | null, b: number | null) {
  if (a === null || b === null || (a === 0 && b !== 0)) return '—';
  if (a === b) return '0%';
  const delta = (b - a) / a;
  if (Math.abs(delta) < 0.001) return delta > 0 ? 'Up <0.1%' : 'Down <0.1%';
  return delta.toLocaleString(undefined, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
}

function sample(period: Period) {
  return `${dates(period)} · ${plural(period.turns, 'turn')}`;
}

export function MemoryComparison({ firstDay, before, after }: MemoryImpact) {
  if (!firstDay)
    return (
      <p className="an-sum">
        No recorded memory use here yet. Once memory is active for a turn, you can compare this work
        with earlier turns.
      </p>
    );
  if (!before || !after)
    return (
      <p className="an-sum">
        First recorded memory use on {firstDay}. Choose a range that includes work since then.
      </p>
    );
  const enough = Math.min(before.turns, after.turns) >= INSIGHT_MIN_TURNS;
  return (
    <>
      <p className="an-insight-lead">
        Memory was active for {after.withMemory} of {plural(after.turns, 'turn')} in the later
        period.
      </p>
      {enough ? (
        <div className="an-table-wrap" tabIndex={0} role="region" aria-label="Turn comparison">
          <table className="an-table">
            <caption>
              Finished chat turns · Changes may reflect differences in tasks or models.
            </caption>
            <thead>
              <tr>
                <th scope="col">Per turn</th>
                <th scope="col" className="num">
                  Before
                  <br />
                  {sample(before)}
                </th>
                <th scope="col" className="num">
                  After
                  <br />
                  {sample(after)}
                </th>
                <th scope="col" className="num">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, key, format]) => {
                const a = before[key];
                const b = after[key];
                return (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td className="num">{a === null ? '—' : format(a)}</td>
                    <td className="num">{b === null ? '—' : format(b)}</td>
                    <td className="num">{change(a, b)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="an-sum">
            Not enough data yet. Each period needs {INSIGHT_MIN_TURNS} finished turns.
          </p>
          <p className="an-sum">
            Before · {sample(before)}
            <br />
            After · {sample(after)}
          </p>
        </>
      )}
      <details className="an-how">
        <summary>How this is worked out</summary>
        <p>
          After starts on the first recorded day with memory ({firstDay}) or the selected start
          date, whichever comes later. Before covers the same number of days just before {firstDay}{' '}
          and can fall outside your selection.
        </p>
        <p>
          Memory tracking covered {before.observed} of {before.turns} turns before and{' '}
          {after.observed} of {after.turns} after. Older turns may have used memory too. This
          comparison cannot tell whether memory caused a change.
        </p>
        <p>
          Camp filters only cover turns with a recorded Camp. Correction rates need{' '}
          {INSIGHT_MIN_TURNS} tracked outcomes per period. Recent outcomes can change.
        </p>
        <p>
          Costs include direct sub-agents and may include estimates. Turns with missing costs are
          excluded from the average. Duration covers the whole turn. Change is relative to the
          earlier value. A dash means too few samples or no meaningful comparison.
        </p>
      </details>
    </>
  );
}
