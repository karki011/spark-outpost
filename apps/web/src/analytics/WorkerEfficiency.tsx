import { providerName, type WorkerEfficiency as Row } from '@spark-outpost/contracts';
import { usd } from './analytics-model.ts';
export function WorkerEfficiency({ rows }: { rows: Row[] | undefined }) {
  if (!rows?.length) return null;
  return (
    <section className="an-card an-wide an-insight">
      <header className="an-card-h">
        <h3>Model efficiency</h3>
      </header>
      <div
        className="an-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Delegated work by model"
      >
        <table className="an-table">
          <caption>
            First worker turn per thread. A completed turn can still fail review. Missing
            measurements appear as a dash.
          </caption>
          <thead>
            <tr>
              {[
                'Worker',
                'Work',
                'Completed',
                'Successful / rated',
                'Avg time',
                'Avg cost',
                'Retries',
                'Handoffs',
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={JSON.stringify([r.provider, r.model, r.tier, r.purpose])}>
                <th scope="row">
                  {providerName(r.provider)} · {r.model}
                </th>
                <td>{r.tier === 'unrated' ? 'Unclassified' : r.tier + ' · ' + r.purpose}</td>
                <td>
                  {r.finished} / {r.tasks}
                </td>
                <td>{r.rated ? r.passed + ' / ' + r.rated : '—'}</td>
                <td>{r.meanMs === null ? '—' : (r.meanMs / 1000).toFixed(1) + 's'}</td>
                <td>{r.meanUsd === null ? '—' : usd(r.meanUsd)}</td>
                <td>{r.retries}</td>
                <td>{r.handoffs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="an-how">
        <summary>How Spark uses these results</summary>
        <p>
          Passing checks and good outcomes count as successful. Failed runs, blockers, unresolved
          findings, corrections and reverts count against them. Unrated results do not affect
          success rates. Cost averages include only reported costs. Retries and handoffs count
          linked continuations on the same or another provider.
        </p>
        <p>
          Automatic routing compares like tasks over 30 days. Each historical signal needs at least
          ten samples. Provider limits and independent review can affect choices immediately.
        </p>
      </details>
    </section>
  );
}
