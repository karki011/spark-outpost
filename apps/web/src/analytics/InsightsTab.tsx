import { WorkerEfficiency } from './WorkerEfficiency.tsx';
import { providerName } from '../chat/provider-name.ts';
import { useId } from 'react';
import type { AnalyticsInsights, Insight, InsightState } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { ratePercent, usd } from './analytics-model.ts';
import { insightsSummary, insightText } from './insights-text.ts';
import { MemoryImpactSection } from './MemoryImpactSection.tsx';
import { SuggestionsSection } from './SuggestionsSection.tsx';

const STATE_LABELS: Record<InsightState, string> = {
  found: 'Worth a look',
  clear: 'Looks fine',
  not_enough_data: 'Not enough data yet',
};

const STATE_PATHS: Record<InsightState, string> = {
  found: 'M8 2 15 14H1zM8 6.5v3.2M8 11.6v.1',
  clear: 'M3 8.5 6.5 12 13 4.5',
  not_enough_data: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.2l2 1.3',
};

function StateBadge({ state }: { state: InsightState }) {
  return (
    <span className={state === 'found' ? 'an-flag an-insight-state' : 'an-chip an-insight-state'}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d={STATE_PATHS[state]}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {STATE_LABELS[state]}
    </span>
  );
}

function costLabel(insight: Insight): string | null {
  if (insight.state !== 'found' || insight.usd === null || insight.basis === null) return null;
  const basis = insight.basis === 'measured' ? 'Measured' : 'Estimated';
  const share = insight.share === null ? '' : ` · ${ratePercent(insight.share)} of spend`;
  return `${basis} · ${usd(insight.usd)}${share}`;
}

function InsightRow({ insight }: { insight: Insight }) {
  const id = useId();
  const text = insightText(insight);
  const cost = costLabel(insight);
  return (
    <section className="an-card an-wide an-insight" aria-labelledby={id}>
      <header className="an-card-h">
        <h3 id={id}>{text.title}</h3>
        <StateBadge state={insight.state} />
        {cost && <span className="an-chip an-insight-cost">{cost}</span>}
      </header>
      <p className="an-insight-lead">{text.headline}</p>
      {text.details.map((line) => (
        <p key={line} className="an-sum">
          {line}
        </p>
      ))}
      {text.action && (
        <p className="an-insight-try">
          <b>Try:</b> {text.action}
        </p>
      )}
      {text.note && <p className="an-insight-try">{text.note}</p>}
      {insight.state === 'found' && insight.chats.length > 0 && (
        <div className="an-insight-chats">
          <span>Where it showed most</span>
          {insight.chats.map((chat) => (
            <button
              key={chat.conversationId}
              type="button"
              className="btn xs line"
              onClick={() => requestChat(chat.conversationId)}
            >
              {chat.title || 'Untitled chat'}
            </button>
          ))}
        </div>
      )}
      <details className="an-how">
        <summary>How this is worked out</summary>
        <p>{text.how}</p>
      </details>
    </section>
  );
}

function ResponseTimes({ rows }: { rows: AnalyticsInsights['responseTimes'] }) {
  if (!rows?.length) return null;
  return (
    <section className="an-card an-wide an-insight">
      <header className="an-card-h">
        <h3>Time to first activity</h3>
      </header>
      <div className="an-table-wrap" tabIndex={0} role="region" aria-label="Response times">
        <table className="an-table">
          <caption>
            From turn start to the first thought, tool call or reply. Tasks, models and connection
            reuse can affect timing.
          </caption>
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">Protocol</th>
              <th scope="col" className="num">
                Turns
              </th>
              <th scope="col" className="num">
                Median
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ provider, version, count, medianMs }) => (
              <tr key={provider + ':' + version}>
                <th scope="row">{providerName(provider)}</th>
                <td>ACP v{version}</td>
                <td className="num">{count.toLocaleString()}</td>
                <td className="num">{medianMs.toLocaleString()} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface InsightsTabProps {
  data: AnalyticsInsights;
  onStartChat: (text: string) => void;
}

export function InsightsTab({ data, onStartChat }: InsightsTabProps) {
  return (
    <div className="an-grid">
      <p className="an-insight-intro an-wide">
        {insightsSummary(data.insights)} Each row comes from what Spark recorded on this computer.
        You decide what to change; nothing here changes a setting by itself.
      </p>
      <MemoryImpactSection choice={data.window} />
      {data.insights.map((insight) => (
        <InsightRow key={insight.id} insight={insight} />
      ))}
      <WorkerEfficiency rows={data.workers} />
      <ResponseTimes rows={data.responseTimes} />
      <SuggestionsSection onStartChat={onStartChat} />
    </div>
  );
}
