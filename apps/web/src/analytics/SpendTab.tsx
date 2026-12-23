import type { AnalyticsSpend } from '@spark-outpost/contracts';
import { providerName } from '../chat/provider-name.ts';
import { formatTokens } from '../chat/composer/model-options.ts';
import { plural, shortDate, usd, verdictName } from './analytics-model.ts';
import { ChartCard, EmptyChart } from './charts/ChartCard.tsx';
import { DailyStack } from './charts/DailyStack.tsx';
import { HBars } from './charts/HBars.tsx';
import { SpendTreemap } from './charts/SpendTreemap.tsx';
import {
  useVerdictPatternIds,
  verdictColor,
  verdictFill,
  VerdictPatterns,
} from './charts/VerdictShape.tsx';
import { MergedPullsCard } from './MergedPullsCard.tsx';
import {
  savingsSummary,
  sourceSummary,
  taskCostSummary,
  treemapSummary,
} from './spend-summaries.ts';

function TaskCosts({ data }: { data: AnalyticsSpend }) {
  const ids = useVerdictPatternIds();
  const rows = data.perTask.filter((row) => row.tasks > 0);
  return (
    <HBars
      ariaLabel="Mean cost per finished turn by outcome"
      defs={<VerdictPatterns ids={ids} />}
      bars={rows.map((row) => ({
        key: row.verdict,
        label: `${verdictName(row.verdict)} (${row.tasks})`,
        value: row.meanUsd ?? 0,
        valueText: usd(row.meanUsd),
        marker: row.medianUsd,
        fill: verdictFill(row.verdict, ids),
        stroke: row.verdict === 'good' ? undefined : verdictColor(row.verdict),
        tip: `${verdictName(row.verdict)}: ${plural(row.tasks, 'turn')}, mean ${usd(row.meanUsd)}, median ${usd(row.medianUsd)}, ${usd(row.costUsd)} in total`,
      }))}
    />
  );
}

export function SpendTab({ data }: { data: AnalyticsSpend }) {
  const agentUsd = data.leaves.reduce((sum, leaf) => sum + leaf.costUsd, 0);
  return (
    <div className="an-grid">
      <ChartCard
        title="Where the money went"
        className="an-wide"
        summary={treemapSummary(data)}
        n={data.leaves.reduce((sum, leaf) => sum + leaf.runs, 0)}
        table={{
          caption: 'Spend by camp, provider and model',
          columns: [
            { label: 'Camp', value: (leaf) => leaf.project },
            { label: 'Provider', value: (leaf) => providerName(leaf.provider) },
            { label: 'Model', value: (leaf) => leaf.modelLabel },
            { label: 'Runs', value: (leaf) => leaf.runs, numeric: true },
            { label: 'Reported', value: (leaf) => usd(leaf.reportedUsd), numeric: true },
            { label: 'Estimated', value: (leaf) => usd(leaf.estimatedUsd), numeric: true },
            { label: 'Total', value: (leaf) => usd(leaf.costUsd), numeric: true },
          ],
          rows: data.leaves,
        }}
      >
        {data.leaves.length === 0 ? (
          <EmptyChart>No priced runs in this range.</EmptyChart>
        ) : (
          <SpendTreemap leaves={data.leaves} total={agentUsd} />
        )}
      </ChartCard>
      <MergedPullsCard data={data} />
      <ChartCard
        title="Cost per finished turn"
        summary={taskCostSummary(data)}
        n={data.finishedTasks}
        noun="turns"
        aside={
          data.costPerGoodUsd !== null ? (
            <span className="an-chip">{usd(data.costPerGoodUsd)} per good outcome</span>
          ) : null
        }
        table={{
          caption: 'Cost per finished turn by outcome',
          columns: [
            { label: 'Outcome', value: (row) => verdictName(row.verdict) },
            { label: 'Turns', value: (row) => row.tasks, numeric: true },
            { label: 'Mean', value: (row) => usd(row.meanUsd), numeric: true },
            { label: 'Median', value: (row) => usd(row.medianUsd), numeric: true },
            { label: 'Total', value: (row) => usd(row.costUsd), numeric: true },
          ],
          rows: data.perTask,
        }}
      >
        {data.finishedTasks === 0 ? (
          <EmptyChart>No finished turns with an outcome yet.</EmptyChart>
        ) : (
          <>
            <TaskCosts data={data} />
            <p className="an-note">Bars show the mean; the tick marks the median.</p>
          </>
        )}
      </ChartCard>
      <ChartCard
        title="Reported and estimated"
        summary={sourceSummary(data)}
        n={data.days.length}
        noun="days"
        table={{
          caption: 'Reported and estimated spend per day',
          columns: [
            { label: 'Date', value: (day) => shortDate(day.date) },
            { label: 'Reported', value: (day) => usd(day.reportedUsd), numeric: true },
            { label: 'Estimated', value: (day) => usd(day.estimatedUsd), numeric: true },
          ],
          rows: data.days,
        }}
      >
        {data.totalUsd === 0 ? (
          <EmptyChart>No spend recorded in this range.</EmptyChart>
        ) : (
          <DailyStack days={data.days} />
        )}
      </ChartCard>
      <ChartCard
        title="What resuming saved"
        summary={savingsSummary(data)}
        n={data.resume.sessionRuns}
        table={{
          caption: 'Savings',
          columns: [
            { label: 'Measure', value: (row) => row[0] },
            { label: 'Value', value: (row) => row[1], numeric: true },
          ],
          rows: [
            ['Jev’s own cost', usd(data.jev.costUsd)],
            ['Resumed sessions', `${data.resume.resumedRuns} of ${data.resume.sessionRuns}`],
            ['Cached input on resumed turns', formatTokens(data.resume.cachedTokens)],
            ['Estimated saving from resuming', usd(data.resume.savedUsd)],
          ] as [string, string][],
        }}
      >
        <dl className="an-stats">
          <div>
            <dt>Resumed sessions</dt>
            <dd>
              {data.resume.resumedRuns} <small>of {data.resume.sessionRuns}</small>
            </dd>
          </div>
          <div>
            <dt>Cached input reused</dt>
            <dd>{formatTokens(data.resume.cachedTokens)}</dd>
          </div>
          <div>
            <dt>Saved by resuming</dt>
            <dd>~{usd(data.resume.savedUsd)}</dd>
          </div>
        </dl>
      </ChartCard>
    </div>
  );
}
