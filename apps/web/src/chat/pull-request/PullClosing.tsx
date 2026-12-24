import { scoreLabel, type PrWatch } from '@spark-outpost/contracts';
import { ReadyListLink } from './ReadyListLink.tsx';
import { XIcon } from '../../ui/icons.tsx';
function Items({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <strong>
        {label} · {items.length}
      </strong>
      {items.map((item) => (
        <div key={item}>{item}</div>
      ))}
    </div>
  );
}

export function PullClosing({ watch, onDismiss }: { watch: PrWatch; onDismiss: () => void }) {
  const result = watch.closing;
  if (!result) return null;
  const stopped = result.capped === false ? 'Score goal not met' : 'Round limit reached';
  return (
    <div className="prc pr-check-result">
      <details className="prc-closing">
        <summary>
          #{watch.number} ·{' '}
          {result.ready ? 'Ready to merge' : stopped + ' · ' + result.reasons.join(' · ')} ·{' '}
          {watch.headSha?.slice(0, 7)}
        </summary>
        <div>
          Checks {watch.checks}
          {watch.failingChecks.map((c) => ' · ' + c.name)}
          {watch.score ? ' · ' + scoreLabel(watch.score) : ''}
        </div>
        <Items label="Fixed" items={result.fixed} />
        <Items label="Pushed back" items={result.pushedBack} />
        <Items label="Left for you" items={result.remaining} />
      </details>
      {watch.clean && <ReadyListLink />}
      <button
        type="button"
        className="btn ghost xs"
        onClick={onDismiss}
        aria-label={'Dismiss summary for #' + watch.number}
      >
        <XIcon />
      </button>
    </div>
  );
}
