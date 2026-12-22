import type { AnalyticsSpend } from '@spark-outpost/contracts';
import { usd } from './analytics-model.ts';
import { ChartCard, EmptyChart } from './charts/ChartCard.tsx';
import { deliverySummary, spanText } from './spend-summaries.ts';

export function MergedPullsCard({ data }: { data: AnalyticsSpend }) {
  const { delivery } = data;
  return (
    <ChartCard
      title="Merged pull requests"
      className="an-wide"
      summary={deliverySummary(data)}
      n={delivery.merged}
      noun="pull requests"
      table={{
        caption: 'Merged pull requests, newest first',
        columns: [
          {
            label: 'Pull request',
            value: (pull) => (
              <a href={pull.url} target="_blank" rel="noreferrer">
                {pull.repo}#{pull.number}
                {pull.title ? ` ${pull.title}` : ''}
              </a>
            ),
          },
          { label: 'Request to merge', value: (pull) => spanText(pull.workMs), numeric: true },
          { label: 'Open to merge', value: (pull) => spanText(pull.openMs), numeric: true },
          { label: 'Cost', value: (pull) => usd(pull.costUsd), numeric: true },
        ],
        rows: delivery.pulls,
      }}
    >
      {delivery.merged === 0 ? (
        <EmptyChart>No merged pull requests in this range.</EmptyChart>
      ) : (
        <dl className="an-stats">
          <div>
            <dt>Cost per merged PR</dt>
            <dd>{usd(delivery.costPerPullUsd)}</dd>
          </div>
          <div>
            <dt>Request to merge</dt>
            <dd>
              {spanText(delivery.medianWorkMs)} <small>median</small>
            </dd>
          </div>
          <div>
            <dt>Open to merge</dt>
            <dd>
              {spanText(delivery.medianOpenMs)} <small>median</small>
            </dd>
          </div>
        </dl>
      )}
      <details className="an-how">
        <summary>How this is worked out</summary>
        <p>
          Counts pull requests opened from your chats and merged in this range. The cost is what
          agents spent in that chat since its previous merge, shared equally when pull requests were
          open at the same time. It leaves out Jev and the chat that started a thread. Request to
          merge runs from the first message you sent for that work, and is blank when only
          automation or another chat asked for it. If part of the work has no known cost, the pull
          request is left out of the average. On a subscription, amounts are list prices.
        </p>
      </details>
    </ChartCard>
  );
}
